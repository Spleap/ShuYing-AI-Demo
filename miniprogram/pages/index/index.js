// index.js
const app = getApp()

Page({
  data: {
    avatarUrl: '',
    avatarFileID: '',
    audioPath: '',
    audioName: '',
    audioFileID: '',
    isGenerating: false,
    progressText: '',
    videoUrl: '',
    taskId: ''
  },

  onLoad: function() {
    this.restoreTask()
  },

  restoreTask: function() {
    const savedTask = wx.getStorageSync('current_kling_task')
    if (savedTask && savedTask.taskId) {
      console.log('恢复未完成任务:', savedTask)
      this.setData({
        isGenerating: true,
        taskId: savedTask.taskId,
        progressText: '恢复进度...'
      })
      this.pollStatus(savedTask.taskId, savedTask.startTime)
    }
  },

  clearTask: function() {
    wx.removeStorageSync('current_kling_task')
    this.setData({
      isGenerating: false,
      progressText: '',
      taskId: '',
      videoUrl: ''
    })
    if (this._pollTimer) clearTimeout(this._pollTimer)
  },

  ensureCloudAvailable: function() {
    if (!wx.cloud) {
      wx.showModal({
        title: '未启用云开发',
        content: '当前基础库不支持云开发能力，请在微信开发者工具切换到 2.2.3+ 基础库并开启云开发。',
        showCancel: false
      })
      return false
    }
    return true
  },

  showCloudPermissionHint: function() {
    wx.showModal({
      title: '没有权限：请先开通云开发',
      content:
        '你遇到的 -601034 是云开发未开通/未选择环境导致。\n\n处理方法：\n1) 微信开发者工具右上角「云开发」开通云开发\n2) 创建云环境（记录环境ID）\n3) 工具栏-详情-本地设置 勾选「使用云开发」\n4) 重新编译运行\n5) 右键 cloudfunctions/kling-api：上传并部署（云端安装依赖）',
      showCancel: false
    })
  },

  handleUploadFail: function(e) {
    const errCode = e && e.errCode
    const errMsg = (e && e.errMsg) || ''
    if (errCode === -601034 || errMsg.indexOf('没有权限') > -1) {
      this.showCloudPermissionHint()
      return
    }
    wx.showToast({ title: '上传失败', icon: 'none' })
  },

  normalizeCallFunctionError: function(err) {
    const errMsg = (err && err.errMsg) ? err.errMsg : (err ? String(err) : '未知错误')
    const lower = errMsg.toLowerCase()
    if (errMsg.indexOf('没有权限') > -1 || (err && err.errCode === -601034)) {
      return {
        title: '没有权限：云开发未开通',
        content:
          '请先按提示开通云开发并选择云环境后再试。\n\n如果你已经开通：检查工具栏「详情」-「本地设置」是否勾选「使用云开发」。'
      }
    }
    if (lower.indexOf('function not found') > -1 || lower.indexOf('not found') > -1) {
      return {
        title: '云函数未部署',
        content:
          '云函数 kling-api 没有部署到当前云环境。\n\n处理方法：右键 cloudfunctions/kling-api → 上传并部署（云端安装依赖），然后重新编译。'
      }
    }
    if (lower.indexOf('timeout') > -1) {
      return {
        title: '云函数超时',
        content:
          '云函数调用超时。\n\n建议：\n1) 等待可灵生成通常较慢，创建任务后轮询即可\n2) 确认云函数已部署且依赖安装成功'
      }
    }
    return { title: '网络请求失败', content: errMsg }
  },

  callKlingCloudFunction: function(data, onSuccess, onFail) {
    wx.cloud.callFunction({
      name: 'kling-api',
      data,
      success: (res) => {
        onSuccess && onSuccess(res)
      },
      fail: (err) => {
        onFail && onFail(err)
        const info = this.normalizeCallFunctionError(err)
        this.handleFail(info.title + '：' + info.content)
      }
    })
  },

  // 选择图片
  chooseImage: function() {
    if (!this.ensureCloudAvailable()) return
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'], // 强制压缩
      sourceType: ['album', 'camera'],
      success: (res) => {
        const tempFilePath = res.tempFilePaths[0];
        
        wx.showLoading({ title: '处理中...' });
        
        // 压缩图片以减少云端压力（API限制300px以上，compressed通常够用且小）
        // 进一步可以用 wx.compressImage 控制质量
        wx.compressImage({
          src: tempFilePath,
          quality: 60, // 适度压缩
          success: (compressRes) => {
            const finalPath = compressRes.tempFilePath
            this.uploadFile(finalPath, 'avatar')
          },
          fail: () => {
             // 压缩失败降级使用原图
             this.uploadFile(tempFilePath, 'avatar')
          }
        })
      }
    })
  },

  uploadFile: function(filePath, type) {
    const extMatch = filePath.match(/\.([^.]+)$/)
    const ext = extMatch ? extMatch[1].toLowerCase() : (type === 'audio' ? 'mp3' : 'jpg')
    const cloudPath = `input/${type}_${Date.now()}_${Math.random().toString(36).slice(-6)}.${ext}`
    wx.cloud.uploadFile({
      cloudPath: cloudPath,
      filePath: filePath,
      success: res => {
        console.log(`上传${type}成功`, res.fileID)
        if (type === 'avatar') {
          this.setData({
            avatarUrl: filePath,
            avatarFileID: res.fileID
          });
        } else {
          this.setData({
            audioPath: filePath, // 补全 audioPath
            audioFileID: res.fileID
          });
        }
        wx.hideLoading();
      },
      fail: e => {
        console.error(`上传${type}失败`, e)
        wx.hideLoading();
        this.handleUploadFail(e)
      }
    });
  },

  // 选择音频
  chooseAudio: function() {
    if (!this.ensureCloudAvailable()) return
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['mp3', 'wav'], // 限制格式：避免 m4a 导致可灵接口 1201
      success: (res) => {
        const file = res.tempFiles[0];
        const name = file.name || ''
        const audioExt = name.includes('.') ? name.split('.').pop().toLowerCase() : ''
        if (audioExt && ['mp3', 'wav'].indexOf(audioExt) === -1) {
          wx.showModal({
            title: '音频格式不支持',
            content: '当前可灵接口对 m4a 等格式经常报错。请先把音频转成 mp3 或 wav 再上传。',
            showCancel: false
          })
          return
        }
        
        wx.showLoading({ title: '上传音频中...' });
        // 暂存音频名用于显示
        this.setData({ audioName: file.name })
        this.uploadFile(file.path, 'audio')
      }
    })
  },

  // 生成视频
  generateVideo: function() {
    if (!this.ensureCloudAvailable()) return
    if (!this.data.avatarFileID || !this.data.audioFileID) {
      wx.showToast({ title: '请先上传图片和音频', icon: 'none' });
      return;
    }

    this.setData({ isGenerating: true, progressText: '启动中...', videoUrl: '' });

    // 调用云函数发起任务
    this.callKlingCloudFunction(
      {
        action: 'createTask',
        avatarFileID: this.data.avatarFileID,
        audioFileID: this.data.audioFileID
      },
      (res) => {
        console.log('任务创建结果', res.result);
        if (res.result && res.result.error) {
          this.handleFail('任务创建失败：' + (res.result.message || '未知错误'))
          return
        }
        if (res.result && res.result.task_id) {
          const taskId = res.result.task_id
          // 持久化任务 ID
          wx.setStorageSync('current_kling_task', {
            taskId: taskId,
            startTime: Date.now()
          })
          
          this.setData({ taskId: taskId, progressText: '处理中...' });
          this.pollStatus(taskId, Date.now());
          return
        }
        this.handleFail('任务创建失败：云函数返回异常')
      }
    )
  },

  // 轮询状态
  pollStatus: function(taskId, startTime) {
    if (!this.data.isGenerating) return;

    // 动态计算轮询间隔：前3分钟5秒一次，3-10分钟20秒一次，10分钟后60秒一次
    const now = Date.now()
    const elapsed = now - (startTime || now)
    let interval = 5000
    if (elapsed > 10 * 60 * 1000) interval = 60000
    else if (elapsed > 3 * 60 * 1000) interval = 20000
    
    // 更新文案提示
    let tip = '处理中'
    if (elapsed > 60000) tip = `处理中(已候${Math.ceil(elapsed/60000)}分)`
    this.setData({ progressText: tip })

    this._pollTimer = setTimeout(() => {
      this.callKlingCloudFunction(
        {
          action: 'checkStatus',
          task_id: taskId
        },
        (res) => {
          console.log('状态查询', res.result);
          if (res.result && res.result.status === 'error') {
            // 遇到错误也不要轻易放弃，可能是短暂波动，继续轮询
            this.pollStatus(taskId, startTime)
            return
          }
          const status = res.result.status;
          
          if (status === 'succeed') {
            this.setData({ 
              isGenerating: false, 
              videoUrl: res.result.videoUrl,
              progressText: '完成'
            });
            wx.removeStorageSync('current_kling_task') // 成功后清除缓存
            wx.showToast({ title: '生成成功', icon: 'success' });
          } else if (status === 'failed') {
            this.handleFail('生成失败: ' + res.result.message);
            wx.removeStorageSync('current_kling_task') // 失败后清除缓存
          } else {
            // 继续轮询
            this.pollStatus(taskId, startTime);
          }
        },
        (err) => {
          console.error('查询状态失败', err);
          // 失败重试，不立即终止
          this.pollStatus(taskId, startTime);
        }
      )
    }, interval);
  },

  handleFail: function(msg) {
    this.setData({ isGenerating: false, progressText: '' });
    wx.showModal({
      title: '提示',
      content: msg,
      showCancel: false
    });
  },

  saveVideo: function() {
    if (!this.data.videoUrl) return;
    
    wx.showLoading({ title: '下载中...' });
    wx.downloadFile({
      url: this.data.videoUrl,
      success: res => {
        wx.saveVideoToPhotosAlbum({
          filePath: res.tempFilePath,
          success: () => {
            wx.hideLoading();
            wx.showToast({ title: '保存成功' });
          },
          fail: err => {
            wx.hideLoading();
            console.error(err);
            // 需要用户授权
            if (err.errMsg.indexOf('auth') > -1) {
              wx.openSetting();
            } else {
              wx.showToast({ title: '保存失败', icon: 'none' });
            }
          }
        })
      },
      fail: () => {
        wx.hideLoading();
        wx.showToast({ title: '下载失败', icon: 'none' });
      }
    })
  }
})
