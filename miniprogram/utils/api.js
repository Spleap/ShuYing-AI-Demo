const app = getApp()

function getToken() {
  return wx.getStorageSync('access_token') || ''
}

function getBaseUrl() {
  const baseUrl = app && app.globalData ? app.globalData.backendBaseUrl : ''
  return (baseUrl || '').replace(/\/+$/, '')
}

function request({ url, method = 'GET', data = undefined, header = {} }) {
  const token = getToken()
  const finalHeader = Object.assign({}, header)
  if (token) {
    finalHeader.Authorization = `Bearer ${token}`
  }

  // 注入前端密钥 (证明请求合法性)
  finalHeader['X-Frontend-Secret'] = 'weibusuiNB'

  return new Promise((resolve, reject) => {
    const payload = {
      url,
      method,
      headers: finalHeader
    }
    if (data !== undefined) {
      payload.data = data
    }

    wx.cloud.callFunction({
      name: 'api-proxy',
      data: payload,
      success: (res) => {
        const result = res.result
        if (result.error) {
          reject(new Error(result.message))
          return
        }
        
        // 透传后端状态码
        const statusCode = result.statusCode || 200
        const respData = result.data

        if (statusCode >= 200 && statusCode < 300) {
          resolve(respData)
        } else {
          if (statusCode === 401 || statusCode === 403) {
            wx.removeStorageSync('access_token')
          }
          reject({ statusCode, data: respData })
        }
      },
      fail: (err) => {
        reject(new Error('云函数调用失败: ' + err.errMsg))
      }
    })
  })
}

function uploadFile({ url, filePath, name, formData = {} }) {
  let targetUrl = url
  if (url.endsWith('/avatar')) targetUrl = url + '_url'
  else if (url.endsWith('/voice')) targetUrl = url + '_url'
  else if (!url.endsWith('_url')) targetUrl = url + '_url' // 尝试自动加 _url

  const m = (filePath || '').match(/\.[^.]+$/)
  const ext = m ? m[0] : ''
  const cloudPath = `temp_uploads/${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`

  return new Promise((resolve, reject) => {
    wx.cloud.uploadFile({
      cloudPath,
      filePath,
      success: (res) => {
        const fileID = res.fileID
        request({
          url: targetUrl,
          method: 'POST',
          data: Object.assign({}, formData, { fileID })
        }).then(resolve).catch(reject)
      },
      fail: (err) => {
        reject(new Error('文件上传失败: ' + err.errMsg))
      }
    })
  })
}

function downloadAuthedFile({ url }) {
  const token = getToken()
  const header = {}
  if (token) {
    header.Authorization = `Bearer ${token}`
  }
  
  // 注入前端密钥
  header['X-Frontend-Secret'] = 'weibusuiNB'

  // 如果 url 是相对路径，需要拼上 BaseUrl
  // 注意：downloadAuthedFile 主要用于下载，但云函数代理下载大文件会有性能和内存限制
  // 如果后端是在公网，建议让前端直接 request 下载（需要配置 download 域名）
  // 或者通过云函数中转（适合小文件）
  // 鉴于目前是 http IP 形式，小程序直接下载可能会受限（需要关闭域名校验）
  
  // 方案：改为通过云函数代理下载，返回 base64 或 文件流（云函数返回 buffer 比较麻烦）
  // 简单起见，这里先改为直接请求，假设用户开启了“不校验合法域名”
  return new Promise((resolve, reject) => {
    wx.request({
      url: `${getBaseUrl()}${url}`,
      method: 'GET',
      header,
      responseType: 'arraybuffer',
      timeout: 20000,
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(res.data)
        } else {
          if (res.statusCode === 401 || res.statusCode === 403) {
            wx.removeStorageSync('access_token')
          }
          reject(res)
        }
      },
      fail: reject
    })
  })
}

module.exports = {
  request,
  uploadFile,
  downloadAuthedFile,
  getBaseUrl
}
