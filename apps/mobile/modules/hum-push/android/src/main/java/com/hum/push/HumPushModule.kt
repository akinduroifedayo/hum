package com.hum.push

import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// The phone's push module (#414): its sealed-text key. The JS side is
// src/push/native.ts; the logic is in SealedKeyStore.java.
class HumPushModule : Module() {
  private val context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("HumPush")

    AsyncFunction("sealedKey") { SealedKeyStore.publicKey(context) }

    AsyncFunction("openSealed") { wakeId: String, ciphertext: String ->
      SealedKeyStore.open(context, wakeId, ciphertext)
    }

    // A no-op: Android's background task fetches with the app's own saved sign-in.
    AsyncFunction("setWakeAccess") { _: String, _: String, _: String -> }

    AsyncFunction("clearWakeAccess") { SealedKeyStore.clear(context) }
  }
}
