Page({
  data: {
    url: '',
    localPath: '',
    downloading: false,
    progress: 0,
    error: ''
  },

  onLoad() {
    const channel = this.getOpenerEventChannel()
    channel.on('open', (data) => {
      const url = data && data.url ? String(data.url) : ''
      this.setData({ url, localPath: '', downloading: false, progress: 0, error: '' })
      if (url) {
        this.download(url)
      }
    })
  },

  download(url) {
    if (!url) return
    if (url.startsWith('wxfile://') || url.startsWith(wx.env.USER_DATA_PATH)) {
      this.setData({ localPath: url, downloading: false, progress: 100, error: '' })
      return
    }
    this.setData({ downloading: true, progress: 0, error: '' })
    const task = wx.downloadFile({
      url,
      timeout: 60000,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          this.setData({ localPath: res.tempFilePath, downloading: false, progress: 100, error: '' })
        } else {
          this.setData({ downloading: false, error: `下载失败(${res.statusCode})` })
        }
      },
      fail: (e) => {
        this.setData({ downloading: false, error: String(e && e.errMsg ? e.errMsg : e) })
      }
    })
    if (task && task.onProgressUpdate) {
      task.onProgressUpdate((p) => {
        this.setData({ progress: p.progress || 0 })
      })
    }
  },

  async saveToAlbum() {
    const filePath = this.data.localPath
    if (!filePath) {
      wx.showToast({ title: '还没下载完成', icon: 'none' })
      return
    }
    try {
      await new Promise((resolve, reject) => {
        wx.saveVideoToPhotosAlbum({ filePath, success: resolve, fail: reject })
      })
      wx.showToast({ title: '已保存到相册', icon: 'success' })
    } catch (e) {
      wx.showModal({ title: '保存失败', content: '请检查相册权限或稍后重试', showCancel: false })
    }
  }
})
