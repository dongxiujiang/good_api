cmake_minimum_required(VERSION 3.22.1)
project("mnn_vlm_jni")

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(MNN_INCLUDE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/mnn_include")
set(MNN_LIB_DIR "${CMAKE_CURRENT_SOURCE_DIR}/../jniLibs/${ANDROID_ABI}")

add_library(mnn_vlm_jni SHARED
    mnn_vlm_jni.cpp
)

target_include_directories(mnn_vlm_jni PRIVATE
    ${MNN_INCLUDE_DIR}
    ${MNN_INCLUDE_DIR}/MNN
    ${MNN_INCLUDE_DIR}/llm
)

add_library(mnn_core SHARED IMPORTED)
set_target_properties(mnn_core PROPERTIES IMPORTED_LOCATION "${MNN_LIB_DIR}/libMNN.so")

add_library(mnn_express SHARED IMPORTED)
set_target_properties(mnn_express PROPERTIES IMPORTED_LOCATION "${MNN_LIB_DIR}/libMNN_Express.so")

add_library(mnn_opencv SHARED IMPORTED)
set_target_properties(mnn_opencv PROPERTIES IMPORTED_LOCATION "${MNN_LIB_DIR}/libMNNOpenCV.so")

add_library(mnn_llm SHARED IMPORTED)
set_target_properties(mnn_llm PROPERTIES IMPORTED_LOCATION "${MNN_LIB_DIR}/libllm.so")

find_library(log-lib log)

target_link_libraries(mnn_vlm_jni
    mnn_llm
    mnn_express
    mnn_opencv
    mnn_core
    ${log-lib}
)
