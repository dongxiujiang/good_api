#include <jni.h>
#include <android/log.h>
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

JNIEXPORT jboolean JNICALL
Java_fun_dongxiu_store_LocalVlmEngine_nativeLoadModel(
        JNIEnv* env,
        jobject /* thiz */,
        jstring jConfigPath,
        jstring jTmpDir,
        jint jThreads) {
    std::lock_guard<std::mutex> lock(g_mutex);
    std::string configPath = jstringToStd(env, jConfigPath);
    std::string tmpDir = jstringToStd(env, jTmpDir);
    int threads = jThreads > 0 ? jThreads : 4;

    if (g_llm != nullptr && g_loaded_config == configPath) {
        return JNI_TRUE;
    }

    releaseLocked();

    try {
        LOGI("Creating MNN LLM from %s", configPath.c_str());
        Llm* llm = Llm::createLLM(configPath);
        if (llm == nullptr) {
            LOGE("Llm::createLLM returned null");
            return JNI_FALSE;
        }

        std::ostringstream cfg;
        cfg << "{"
            << "\"tmp_path\":\"" << tmpDir << "\","
            << "\"use_mmap\":true,"
            << "\"thread_num\":" << threads << ","
            << "\"precision\":\"low\","
            << "\"memory\":\"low\","
            << "\"temperature\":0.1,"
            << "\"topP\":0.8,"
            << "\"topK\":20,"
            << "\"penalty\":1.05,"
            << "\"max_new_tokens\":2048,"
            << "\"jinja\":{\"context\":{\"enable_thinking\":false}},"
            << "\"mllm\":{\"backend_type\":\"cpu\",\"thread_num\":" << threads
            << ",\"precision\":\"low\",\"memory\":\"low\"}"
            << "}";
        llm->set_config(cfg.str());

        if (!llm->load()) {
            LOGE("llm->load() failed for %s", configPath.c_str());
            Llm::destroy(llm);
            return JNI_FALSE;
        }

        g_llm = llm;
        g_loaded_config = configPath;
        LOGI("MNN LLM loaded successfully");
        return JNI_TRUE;
    } catch (const std::exception& e) {
        LOGE("Exception loading MNN LLM: %s", e.what());
        releaseLocked();
        return JNI_FALSE;
    } catch (...) {
        LOGE("Unknown exception loading MNN LLM");
        releaseLocked();
        return JNI_FALSE;
    }
}

JNIEXPORT jstring JNICALL
Java_fun_dongxiu_store_LocalVlmEngine_nativeAnalyzeImage(
        JNIEnv* env,
        jobject /* thiz */,
        jstring jImagePath,
        jstring jPrompt,
        jint jMaxTokens) {
    std::lock_guard<std::mutex> lock(g_mutex);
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
Java_fun_dongxiu_store_LocalVlmEngine_nativeReleaseModel(
        JNIEnv* /* env */,
        jobject /* thiz */) {
    std::lock_guard<std::mutex> lock(g_mutex);
    releaseLocked();
}

}  // extern "C"
