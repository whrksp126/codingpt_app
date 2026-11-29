package com.ghmate.codingpt.app

import android.graphics.Rect
import android.view.View
import android.view.ViewTreeObserver
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.PixelUtil
import com.facebook.react.uimanager.UIManagerHelper

// Modal(별도 창) 안에서 키보드가 덮는 높이를 **그 창에서** 잰다.
//  RN 의 keyboardDidShow 는 Activity 창의 가시 영역으로 판정해서, 시스템 바 투명 Modal 위에 뜬 키보드를 놓친다
//  (Note9·Android 10: 시트 입력칸·버튼이 키보드에 가림). 시트가 이미 줄어든 만큼은 빠지도록
//  '지정한 뷰의 바닥이 키보드 윗변보다 얼마나 아래인가'를 보낸다 — 여백을 줘도 그 뷰 크기는 안 바뀌어 되먹임이 없다.
class ModalImeModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName() = "ModalIme"

  private class Watch(val view: View, val layout: ViewTreeObserver.OnGlobalLayoutListener, val draw: ViewTreeObserver.OnPreDrawListener)
  private val watches = HashMap<Int, Watch>()

  @ReactMethod
  fun observe(tag: Int) {
    ctx.runOnUiQueueThread {
      val view = try { UIManagerHelper.getUIManagerForReactTag(ctx, tag)?.resolveView(tag) } catch (_: Throwable) { null }
      if (view == null || watches.containsKey(tag)) return@runOnUiQueueThread
      var last = -1
      val check = {
        val px = overlap(view)
        if (px != last) {
          last = px
          val m = Arguments.createMap()
          m.putInt("tag", tag)
          m.putDouble("overlap", PixelUtil.toDIPFromPixel(px.toFloat()).toDouble())
          if (ctx.hasActiveReactInstance()) {
            ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("cptModalIme", m)
          }
        }
      }
      // 시스템 바 투명 창은 키보드가 떠도 다시 배치되지 않을 수 있다(배치 콜백만으로는 놓친다) → 그리기 직전에도 본다.
      val layout = ViewTreeObserver.OnGlobalLayoutListener { check() }
      val draw = ViewTreeObserver.OnPreDrawListener { check(); true }
      view.viewTreeObserver.addOnGlobalLayoutListener(layout)
      view.viewTreeObserver.addOnPreDrawListener(draw)
      watches[tag] = Watch(view, layout, draw)
      check()
    }
  }

  @ReactMethod
  fun unobserve(tag: Int) {
    ctx.runOnUiQueueThread {
      val w = watches.remove(tag) ?: return@runOnUiQueueThread
      val o = w.view.viewTreeObserver
      if (o.isAlive) { o.removeOnGlobalLayoutListener(w.layout); o.removeOnPreDrawListener(w.draw) }
    }
  }

  @ReactMethod fun addListener(eventName: String) {}
  @ReactMethod fun removeListeners(count: Int) {}

  private fun overlap(view: View): Int {
    val root = view.rootView ?: return 0
    val loc = IntArray(2)
    root.getLocationOnScreen(loc)
    val rootBottom = loc[1] + root.height
    val insets = ViewCompat.getRootWindowInsets(root)
    val nav = insets?.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.navigationBars())?.bottom ?: 0
    val imeInset = insets?.getInsets(WindowInsetsCompat.Type.ime())?.bottom ?: 0
    val r = Rect()
    root.getWindowVisibleDisplayFrame(r)
    val covered = maxOf(0, rootBottom - r.bottom)
    // 구 API 는 ime 인셋이 비는 창이 있어 가시 영역과 함께 본다. 내비게이션 바 정도의 차이는 키보드가 아니다.
    val ime = maxOf(imeInset, if (covered > nav + PixelUtil.toPixelFromDIP(60f)) covered else 0)
    if (ime <= 0) return 0
    view.getLocationOnScreen(loc)
    return maxOf(0, loc[1] + view.height - (rootBottom - ime))
  }
}
