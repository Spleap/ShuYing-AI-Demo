const api = require('../../utils/api')

Page({
  data: {
    me: null,
    avatarPreviewPath: ''
  },

  async onShow() {
    const token = wx.getStorageSync('access_token')
    if (!token) {
      wx.redirectTo({ url: '/pages/login/login' })
      return
    }
    await this.refresh()
  },

  async refresh() {
    try {
      const me = await api.request({ url: '/v2/me' })
      this.setData({ me })
      if (me.avatar_ready) {
        await this.loadAvatar()
      } else {
        this.setData({ avatarPreviewPath: '' })
      }
    } catch (e) {
      wx.removeStorageSync('access_token')
      wx.redirectTo({ url: '/pages/login/login' })
    }
  },

  async loadAvatar() {
    try {
      const buffer = await api.downloadAuthedFile({ url: '/v2/me/avatar' })
      const fs = wx.getFileSystemManager()
      const filePath = `${wx.env.USER_DATA_PATH}/me_avatar_${Date.now()}.jpg`
      fs.writeFileSync(filePath, buffer, 'binary')
      this.setData({ avatarPreviewPath: filePath })
    } catch (e) {}
  },

  goInit() {
    wx.navigateTo({ url: '/pages/init/init' })
  },

  async resetVoice() {
    try {
      const res = await wx.showModal({
        title: '确认重置',
        content: '重置后将清空当前音色ID，需要重新上传录音复刻。是否继续？',
        confirmText: '继续',
        cancelText: '取消'
      })
      if (!res.confirm) return

      await api.request({ url: '/v2/profile/voice_reset', method: 'POST', data: {} })
      await this.refresh()
      wx.showToast({ title: '已重置', icon: 'success' })
      wx.navigateTo({ url: '/pages/init/init' })
    } catch (e) {
      wx.showModal({ title: '失败', content: JSON.stringify(e), showCancel: false })
    }
  },

  logout() {
    wx.removeStorageSync('access_token')
    wx.removeStorageSync('video_history')
    wx.redirectTo({ url: '/pages/login/login' })
  }
})
