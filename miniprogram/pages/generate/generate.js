const api = require('../../utils/api')

function loadHistory() {
  return wx.getStorageSync('video_history') || []
}

function saveHistory(list) {
  wx.setStorageSync('video_history', list)
}

Page({
  data: {
    me: null,
    text: '',
    generating: false,
    history: []
  },

  async onShow() {
    const token = wx.getStorageSync('access_token')
    if (!token) {
      wx.redirectTo({ url: '/pages/login/login' })
      return
    }
    this.setData({ history: loadHistory() })
    await this.refreshMe()
  },

  async refreshMe() {
    try {
      const me = await api.request({ url: '/v2/me' })
      this.setData({ me })
      if (!me.avatar_ready || !me.voice_ready) {
        wx.redirectTo({ url: '/pages/init/init' })
      }
    } catch (e) {
      wx.removeStorageSync('access_token')
      wx.redirectTo({ url: '/pages/login/login' })
    }
  },

  handleInput(e) {
    this.setData({ text: e.detail.value })
  },

  async generate() {
    const text = (this.data.text || '').trim()
    if (!text) {
      wx.showToast({ title: '请输入文字', icon: 'none' })
      return
    }
    this.setData({ generating: true })
    try {
      const res = await api.request({
        url: '/v2/generate_video',
        method: 'POST',
        data: { text }
      })

      const entry = {
        task_id: res.task_id,
        text,
        status: res.status,
        message: res.message || '',
        video_url: '',
        created_at: Date.now()
      }

      const history = [entry].concat(loadHistory()).slice(0, 50)
      saveHistory(history)
      this.setData({ history })

      this.pollVideo(res.task_id)
      this.setData({ text: '' })
    } catch (e) {
      const msg = (e && e.data && e.data.detail) ? e.data.detail : JSON.stringify(e)
      wx.showModal({ title: '提交失败', content: msg, showCancel: false })
    } finally {
      this.setData({ generating: false })
    }
  },

  async pollVideo(taskId) {
    const poll = async () => {
      try {
        const res = await api.request({ url: `/v2/video_status/${taskId}` })
        const history = loadHistory().map((it) => {
          if (it.task_id === taskId) {
            return Object.assign({}, it, {
              status: res.status,
              message: res.message || '',
              video_url: res.video_url || it.video_url
            })
          }
          return it
        })
        saveHistory(history)
        this.setData({ history })

        if (res.status === 'completed' || res.status === 'failed') {
          return
        }
        setTimeout(poll, 3000)
      } catch (e) {
        setTimeout(poll, 5000)
      }
    }
    poll()
  },

  openVideo(e) {
    const url = e.currentTarget.dataset.url
    if (!url) return
    wx.navigateTo({
      url: '/pages/video/video',
      success: (res) => {
        res.eventChannel.emit('open', { url })
      }
    })
  },

  async downloadVideo(e) {
    const url = e.currentTarget.dataset.url
    if (!url) return

    wx.showLoading({ title: '下载中...' })
    try {
      const downloadRes = await new Promise((resolve, reject) => {
        wx.downloadFile({ url, success: resolve, fail: reject })
      })

      const tempFilePath = downloadRes.tempFilePath

      await new Promise((resolve, reject) => {
        wx.saveVideoToPhotosAlbum({ filePath: tempFilePath, success: resolve, fail: reject })
      })

      wx.showToast({ title: '已保存到相册', icon: 'success' })
    } catch (e) {
      wx.showModal({ title: '保存失败', content: '请检查相册权限或稍后重试', showCancel: false })
    } finally {
      wx.hideLoading()
    }
  }
})
