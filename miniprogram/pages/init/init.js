const api = require('../../utils/api')

Page({
  data: {
    loadingAvatar: false,
    loadingVoice: false,
    me: null,
    avatarPreviewPath: '',
    voiceTaskId: '',
    voiceStatus: '',
    voiceMessage: ''
  },

  async onShow() {
    const token = wx.getStorageSync('access_token')
    if (!token) {
      wx.redirectTo({ url: '/pages/login/login' })
      return
    }
    await this.refreshMe()
  },

  async refreshMe() {
    try {
      const me = await api.request({ url: '/v2/me' })
      this.setData({ me })
      if (me.avatar_ready) {
        await this.loadAvatarPreview()
      }
    } catch (e) {
      wx.showModal({ title: '错误', content: '无法获取用户信息，请重新登录', showCancel: false })
      wx.removeStorageSync('access_token')
      wx.redirectTo({ url: '/pages/login/login' })
    }
  },

  async bindExistingVoice() {
    this.setData({ loadingVoice: true, voiceStatus: '', voiceMessage: '' })
    try {
      await api.request({ url: '/v2/profile/voice_bind_existing', method: 'POST', data: {} })
      await this.refreshMe()
      wx.showToast({ title: '已绑定音色', icon: 'success' })
    } catch (e) {
      wx.showModal({ title: '绑定失败', content: JSON.stringify(e), showCancel: false })
    } finally {
      this.setData({ loadingVoice: false })
    }
  },

  async loadAvatarPreview() {
    try {
      const buffer = await api.downloadAuthedFile({ url: '/v2/me/avatar' })
      const fs = wx.getFileSystemManager()
      const filePath = `${wx.env.USER_DATA_PATH}/avatar_${Date.now()}.jpg`
      fs.writeFileSync(filePath, buffer, 'binary')
      this.setData({ avatarPreviewPath: filePath })
    } catch (e) {}
  },

  chooseAvatar() {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['album', 'camera'],
      success: async (res) => {
        const tempFilePath = res.tempFilePaths[0]
        this.setData({ loadingAvatar: true })
        try {
          await api.uploadFile({
            url: '/v2/profile/avatar',
            filePath: tempFilePath,
            name: 'avatar_file'
          })
          await this.refreshMe()
          wx.showToast({ title: '头像已上传', icon: 'success' })
        } catch (e) {
          wx.showModal({ title: '上传失败', content: JSON.stringify(e), showCancel: false })
        } finally {
          this.setData({ loadingAvatar: false })
        }
      }
    })
  },

  chooseVoice() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['mp3', 'wav', 'm4a', 'aac'],
      success: async (res) => {
        const file = res.tempFiles[0]
        this.setData({ loadingVoice: true, voiceStatus: '', voiceMessage: '' })
        try {
          const result = await api.uploadFile({
            url: '/v2/profile/voice',
            filePath: file.path,
            name: 'voice_file'
          })
          const taskId = result.task_id
          this.setData({ voiceTaskId: taskId, voiceStatus: result.status, voiceMessage: result.message || '' })

          if (result.status === 'completed') {
            await this.refreshMe()
            wx.showToast({ title: '音色已更新', icon: 'success' })
            return
          }

          await this.pollVoiceStatus(taskId)
        } catch (e) {
          wx.showModal({ title: '上传失败', content: JSON.stringify(e), showCancel: false })
        } finally {
          this.setData({ loadingVoice: false })
        }
      }
    })
  },

  async pollVoiceStatus(taskId) {
    const poll = async () => {
      const res = await api.request({ url: `/v2/voice_status/${taskId}` })
      this.setData({ voiceStatus: res.status, voiceMessage: res.message || '' })
      if (res.status === 'completed') {
        await this.refreshMe()
        wx.showToast({ title: '音色已更新', icon: 'success' })
        return
      }
      if (res.status === 'failed') {
        const msg = String(res.message || '')
        const msgLower = msg.toLowerCase()
        if (msgLower.includes('2039') || msgLower.includes('duplicate')) {
          try {
            await this.bindExistingVoice()
          } catch (e) {
            await this.refreshMe()
          }
        }
        return
      }
      setTimeout(poll, 2000)
    }
    poll()
  },

  goGenerate() {
    wx.switchTab({ url: '/pages/generate/generate' })
  }
})
