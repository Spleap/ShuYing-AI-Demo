const api = require('../../utils/api')

Page({
  data: {
    loading: false
  },

  onLoad() {
    const token = wx.getStorageSync('access_token')
    if (token) {
      this.bootstrap()
    }
  },

  async bootstrap() {
    this.setData({ loading: true })
    try {
      const me = await api.request({ url: '/v2/me' })
      if (me.avatar_ready && me.voice_ready) {
        wx.switchTab({ url: '/pages/generate/generate' })
      } else {
        wx.redirectTo({ url: '/pages/init/init' })
      }
    } catch (e) {
      wx.removeStorageSync('access_token')
    } finally {
      this.setData({ loading: false })
    }
  },

  async handleLogin() {
    if (!wx.cloud) {
      wx.showToast({ title: '未启用云开发', icon: 'none' })
      return
    }
    this.setData({ loading: true })
    try {
      const data = await api.request({ 
        url: '/auth/wechat_login', 
        method: 'POST',
      })
      
      if (!data.access_token) {
        throw new Error('登录失败：未拿到 access_token')
      }
      wx.setStorageSync('access_token', data.access_token)
      await this.bootstrap()
    } catch (e) {
      console.error('登录异常详情:', e)
      let msg = '未知错误'
      if (typeof e === 'string') msg = e
      else if (e && e.message) msg = e.message
      else if (e && e.errMsg) msg = e.errMsg // 微信云函数常见错误字段
      else msg = JSON.stringify(e)

      wx.showModal({ title: '登录失败', content: msg, showCancel: false })
    } finally {
      this.setData({ loading: false })
    }
  }
})
