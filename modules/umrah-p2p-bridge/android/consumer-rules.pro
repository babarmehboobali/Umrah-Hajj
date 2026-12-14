# Umrah P2P bridge: Expo module + JNI entry points must survive R8.
-keep class com.smartpathapps.umrahp2p.** { *; }
-keepclasseswithmembernames class * { native <methods>; }
-keep class com.google.android.gms.nearby.** { *; }
