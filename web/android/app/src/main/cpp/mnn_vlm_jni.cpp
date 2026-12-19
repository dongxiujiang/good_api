#include <jni.h>
#include <android/log.h>
#include <atomic>
#include <cerrno>
#include <cstdio>
#include <cstring>
#include <memory>
#include <mutex>
#include <sstream>
#include <string>

#include "llm/llm.hpp"

#define LOG_TAG "MnnVlmJni"
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, LOG_TAG, __VA_ARGS__)

using namespace MNN::Transformer;

namespace {
std::mutex g_mutex;
Llm* g_llm = nullptr;
std::string g_loaded_config;
std::atomic<bool> g_cancel_requested{false};

std::string jstringToStd(JNIEnv* env, jstring jstr) {
    if (!jstr) return "";
    const char* chars = env->GetStringUTFChars(jstr, nullptr);
    if (!chars) return "";
    std::string res(chars);
    env->ReleaseStringUTFChars(jstr, chars);
    return res;
}

void releaseLocked() {
    if (g_llm != nullptr) {
        Llm::destroy(g_llm);
        g_llm = nullptr;
        g_loaded_config.clear();
        LOGI("Released MNN LLM instance");
    }
}
}  // namespace

extern "C" {

JNIEXPORT jstring JNICALL
Java_fun_dongxiu_store_LocalVlmEngine_nativeLoadModel(
        JNIEnv* env,
        jobject /* thiz */,
        jstring jConfigPath,
        jstring jTmpDir,
        jint jThreads,
        jboolean jDisableThinking) {
    std::lock_guard<std::mutex> lock(g_mutex);
    std::string configPath = jstringToStd(env, jConfigPath);
    std::string tmpDir = jstringToStd(env, jTmpDir);
    int threads = jThreads > 0 ? jThreads : 4;
    bool disableThinking = (jDisableThinking == JNI_TRUE);

    if (g_llm != nullptr && g_loaded_config == configPath) {
        return env->NewStringUTF("OK");
    }

    releaseLocked();

    FILE* fp = std::fopen(configPath.c_str(), "rb");
    if (fp == nullptr) {
        std::string err = std::string("ERR:fopen(config.json) failed: ") + std::strerror(errno);
        LOGE("%s (%s)", err.c_str(), configPath.c_str());
        return env->NewStringUTF(err.c_str());
    }
    std::fclose(fp);

    auto tryLoad = [&](bool useMmap, std::string& outErr) -> Llm* {
        LOGI("Creating MNN LLM from %s (useMmap=%d, disableThinking=%d)",
             configPath.c_str(), useMmap ? 1 : 0, disableThinking ? 1 : 0);
        Llm* llm = Llm::createLLM(configPath);
        if (llm == nullptr) {
            outErr = "ERR:createLLM returned null";
            LOGE("%s", outErr.c_str());
            return nullptr;
        }

        std::ostringstream cfg;
        cfg << "{";
        if (useMmap && !tmpDir.empty()) {
            cfg << "\"tmp_path\":\"" << tmpDir << "\",\"use_mmap\":true,";
        } else {
            cfg << "\"use_mmap\":false,";
        }
        cfg << "\"thread_num\":" << threads << ","
            << "\"precision\":\"normal\","
            << "\"memory\":\"low\","
            << "\"sampler_type\":\"greedy\","
            << "\"topK\":1,"
            << "\"penalty\":1.05,"
            << "\"max_new_tokens\":2048,";
        if (disableThinking) {
            cfg << "\"jinja\":{\"context\":{\"enable_thinking\":false}},";
        }
        cfg << "\"mllm\":{\"backend_type\":\"cpu\",\"thread_num\":" << threads
            << ",\"precision\":\"normal\",\"memory\":\"low\"}"
            << "}";

        if (!llm->set_config(cfg.str())) {
            outErr = "ERR:set_config failed";
            LOGE("%s", outErr.c_str());
            Llm::destroy(llm);
            return nullptr;
        }

        if (!llm->load()) {
            outErr = useMmap ? "ERR:llm->load(mmap=true) failed" : "ERR:llm->load(mmap=false) failed";
            LOGE("%s for %s", outErr.c_str(), configPath.c_str());
            Llm::destroy(llm);
            return nullptr;
        }
        return llm;
    };

    try {
        std::string err1;
        Llm* llm = tryLoad(true, err1);
        if (llm == nullptr) {
            std::string err2;
            llm = tryLoad(false, err2);
            if (llm == nullptr) {
                std::string combined = err1 + " | fallback: " + err2;
                return env->NewStringUTF(combined.c_str());
            }
        }

        g_llm = llm;
        g_loaded_config = configPath;
        LOGI("MNN LLM loaded successfully");
        return env->NewStringUTF("OK");
    } catch (const std::exception& e) {
        std::string err = std::string("ERR:exception: ") + e.what();
        LOGE("%s", err.c_str());
        releaseLocked();
        return env->NewStringUTF(err.c_str());
    } catch (...) {
        LOGE("Unknown exception loading MNN LLM");
        releaseLocked();
        return env->NewStringUTF("ERR:unknown C++ exception");
    }
}

JNIEXPORT jstring JNICALL
Java_fun_dongxiu_store_LocalVlmEngine_nativeAnalyzeImage(
        JNIEnv* env,
        jobject /* thiz */,
        jstring jImagePath,
        jstring jPrompt,
        jint jMaxTokens) {
    if (g_cancel_requested.exchange(false)) {
        return env->NewStringUTF("__ERR__:CANCELLED");
    }
    std::lock_guard<std::mutex> lock(g_mutex);
    if (g_cancel_requested.exchange(false)) {
        return env->NewStringUTF("__ERR__:CANCELLED");
    }
    if (g_llm == nullptr) {
        return env->NewStringUTF("__ERR__:MODEL_NOT_LOADED");
    }

    std::string imagePath = jstringToStd(env, jImagePath);
    std::string prompt = jstringToStd(env, jPrompt);
    int maxTokens = jMaxTokens > 0 ? jMaxTokens : 2048;

    try {
        g_llm->reset();
        std::string fullPrompt = "<img>" + imagePath + "</img>" + prompt;
        std::ostringstream out;
        LOGI("Running MNN VLM inference on %s (maxTokens=%d)", imagePath.c_str(), maxTokens);
        g_llm->response(fullPrompt, &out, nullptr, maxTokens);
        const LlmContext* ctx = g_llm->getContext();
        if (ctx != nullptr && ctx->status == LlmStatus::INTERNAL_ERROR) {
            LOGE("MNN VLM internal error during response");
            g_llm->reset();
            return env->NewStringUTF("__ERR__:INTERNAL_ERROR");
        }
        std::string text = out.str();
        LOGI("MNN VLM finished, output bytes=%zu", text.size());
        g_llm->reset();
        return env->NewStringUTF(text.c_str());
    } catch (const std::exception& e) {
        LOGE("Exception during MNN VLM inference: %s", e.what());
        std::string err = std::string("__ERR__:") + e.what();
        return env->NewStringUTF(err.c_str());
    } catch (...) {
        LOGE("Unknown exception during MNN VLM inference");
        return env->NewStringUTF("__ERR__:UNKNOWN_EXCEPTION");
    }
}

JNIEXPORT void JNICALL
Java_fun_dongxiu_store_LocalVlmEngine_nativeCancelInference(
        JNIEnv* /* env */,
        jobject /* thiz */) {
    g_cancel_requested.store(true);
    LOGI("MNN VLM inference cancel requested");
}

JNIEXPORT void JNICALL
Java_fun_dongxiu_store_LocalVlmEngine_nativeReleaseModel(
        JNIEnv* /* env */,
        jobject /* thiz */) {
    std::lock_guard<std::mutex> lock(g_mutex);
    releaseLocked();
}

}  // extern "C"
