// SmartPath Apps — confidential. Expo Modules glue: one synchronous function over InfoEngineBridgeCore.
// The native library is loaded lazily on the first call, so an app that never calls the module pays nothing,
// and an ABI without libinfoengine.so reports isAvailable = false instead of crashing.
package com.smartpathapps.sdk.infoengine.rn

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmartPathInfoEngineModule : Module() {
    private val core = InfoEngineBridgeCore()

    override fun definition() = ModuleDefinition {
        Name("SmartPathInfoEngine")
        Function("invoke") { method: String, argsJson: String -> core.invoke(method, argsJson) }
        OnDestroy { core.closeAll() }
    }
}
