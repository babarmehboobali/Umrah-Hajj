# JNI binds static symbols Java_com_smartpathapps_sdk_infoengine_InformationEngineNative_*: keep names under R8.
-keep class com.smartpathapps.sdk.infoengine.** { *; }
-keepclasseswithmembernames class * { native <methods>; }
