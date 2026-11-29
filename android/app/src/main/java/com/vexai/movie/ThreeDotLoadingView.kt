package com.vexai.movie

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.AttributeSet
import android.util.TypedValue
import android.view.View
import android.view.animation.LinearInterpolator
import kotlin.math.sin

/**
 * Three-dot buffering animation used by the fullscreen Media3 PlayerView.
 *
 * The PlayerView only toggles the visibility of the view with id exo_buffering,
 * so this view starts and stops its own animation with its visibility.
 */
class ThreeDotLoadingView @JvmOverloads constructor(
  context: Context,
  attrs: AttributeSet? = null,
  defStyleAttr: Int = 0
) : View(context, attrs, defStyleAttr) {

  private val dotRadius = dp(6f)
  private val dotGap = dp(10f)
  private val bounceDistance = dp(10f)
  private val horizontalPadding = dp(5f)
  private val verticalPadding = dp(5f)
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    color = Color.WHITE
    setShadowLayer(dp(3f), 0f, dp(1f), 0x99000000.toInt())
  }

  private var progress = 0f
  private var animator: ValueAnimator? = null

  init {
    setLayerType(LAYER_TYPE_SOFTWARE, null)
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    val desiredWidth = (dotRadius * 2f * 3f + dotGap * 2f + horizontalPadding * 2f).toInt()
    val desiredHeight = (dotRadius * 2f + bounceDistance + verticalPadding * 2f).toInt()
    setMeasuredDimension(
      resolveSize(desiredWidth, widthMeasureSpec),
      resolveSize(desiredHeight, heightMeasureSpec)
    )
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val totalWidth = dotRadius * 2f * 3f + dotGap * 2f
    val startX = (width - totalWidth) / 2f + dotRadius
    // Keep the bounced dot and its shadow inside the View's bounds.
    val baseY = height - verticalPadding - dotRadius

    for (index in 0..2) {
      val phase = (progress + index * 0.18f) % 1f
      val bump = sin(phase * Math.PI).toFloat().coerceAtLeast(0f)
      paint.alpha = ((0.42f + 0.58f * bump) * 255f).toInt()
      val x = startX + index * (dotRadius * 2f + dotGap)
      val y = baseY - bounceDistance * bump
      canvas.drawCircle(x, y, dotRadius, paint)
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    updateAnimation()
  }

  override fun onDetachedFromWindow() {
    stopAnimation()
    super.onDetachedFromWindow()
  }

  override fun onVisibilityChanged(changedView: View, visibility: Int) {
    super.onVisibilityChanged(changedView, visibility)
    updateAnimation()
  }

  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    updateAnimation()
  }

  private fun updateAnimation() {
    if (isShown) {
      startAnimation()
    } else {
      stopAnimation()
    }
  }

  private fun startAnimation() {
    if (animator?.isRunning == true) return
    animator = ValueAnimator.ofFloat(0f, 1f).apply {
      duration = 900L
      repeatCount = ValueAnimator.INFINITE
      interpolator = LinearInterpolator()
      addUpdateListener {
        progress = it.animatedValue as Float
        invalidate()
      }
      start()
    }
  }

  private fun stopAnimation() {
    animator?.cancel()
    animator = null
    progress = 0f
    invalidate()
  }

  private fun dp(value: Float): Float =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, resources.displayMetrics)
}
