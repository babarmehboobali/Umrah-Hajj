package com.smartpathapps.umrahp2p

import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.TranslatorOptions
import expo.modules.kotlin.Promise

// Optional QA chat translation. The download API accepts no message data. Translating never invokes it.
internal object OfflineChatTranslation {
  fun run(app: String?, op: String, src: String, dst: String, text: String, promise: Promise) {
    val fail = { promise.resolve(null) }
    if (app != "com.smartpathapps.umrahoffline.qa" || src == dst || op !in setOf("installed","download","translate") ||
        (op == "translate" && (text.isBlank() || text.length > 4096)) ||
        (op != "translate" && text.isNotEmpty())) { fail(); return }
    try {
      val source = TranslateLanguage.fromLanguageTag(src)
      val target = TranslateLanguage.fromLanguageTag(dst)
      if (source == null || target == null) { fail(); return }
      if (op == "installed") {
        val required = setOf(source,target) - TranslateLanguage.ENGLISH
        RemoteModelManager.getInstance().getDownloadedModels(TranslateRemoteModel::class.java)
          .addOnCompleteListener { task ->
            if (task.isSuccessful) promise.resolve(task.result.map { it.language }.containsAll(required))
            else fail()
          }
        return
      }
      val client = Translation.getClient(TranslatorOptions.Builder()
        .setSourceLanguage(source).setTargetLanguage(target).build())
      try {
        if (op == "download") {
          client.downloadModelIfNeeded(DownloadConditions.Builder().requireWifi().build())
            .addOnCompleteListener { task -> client.close(); promise.resolve(task.isSuccessful) }
        } else {
          client.translate(text).addOnCompleteListener { task ->
            client.close()
            if (task.isSuccessful) promise.resolve(task.result) else fail()
          }
        }
      } catch (_: Exception) { client.close(); fail() }
    } catch (_: Exception) { fail() }
  }
}
