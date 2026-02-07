const cloud = require('wx-server-sdk')
const axios = require('axios')
const crypto = require('crypto')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

exports.main = async () => {
  const { OPENID } = cloud.getWXContext()
  const backendBaseUrl = (process.env.BACKEND_BASE_URL || '').replace(/\/+$/, '')
  const sharedSecret = process.env.BACKEND_SHARED_SECRET

  if (!backendBaseUrl) {
    return { error: true, message: '云函数未配置 BACKEND_BASE_URL' }
  }
  if (!sharedSecret) {
    return { error: true, message: '云函数未配置 BACKEND_SHARED_SECRET' }
  }

  const ts = Math.floor(Date.now() / 1000)
  const sig = crypto.createHmac('sha256', sharedSecret).update(`${OPENID}:${ts}`).digest('hex')

  try {
    const res = await axios.post(
      `${backendBaseUrl}/auth/wechat_login`,
      {
        wechat_id: OPENID,
        timestamp: ts,
        signature: sig
      },
      { timeout: 10000, validateStatus: () => true }
    )

    if (res.status < 200 || res.status >= 300) {
      const msg = res && res.data ? (typeof res.data === 'string' ? res.data : JSON.stringify(res.data)) : `HTTP ${res.status}`
      return { error: true, message: msg }
    }

    return Object.assign({ wechat_id: OPENID }, res.data)
  } catch (e) {
    const msg = e && e.response && e.response.data ? JSON.stringify(e.response.data) : (e && e.message ? e.message : String(e))
    return { error: true, message: msg }
  }
}
