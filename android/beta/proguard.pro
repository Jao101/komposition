# QuickJS sucht diese Klassen beim Namen (FindClass in libquickjs.so)
-keep class com.dokar.quickjs.** { *; }
-keep class kotlin.Unit { *; }
-keep class kotlin.UByteArray { *; }
-dontwarn org.slf4j.**
