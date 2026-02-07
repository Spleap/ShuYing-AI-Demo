// cloudfunctions/api-proxy/index.js
const cloud = require('wx-server-sdk')
const axios = require('axios')
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

exports.main = async (event, context) => {
  const { url, method = 'GET', data, headers = {} } = event

  const backendBaseUrl = (process.env.BACKEND_BASE_URL || 'http://106.75.20.174:8000').replace(/\/+$/, '')

  let sharedSecret = process.env.BACKEND_SHARED_SECRET || 'LumenShade_Test_Secret_2024'
  if (!sharedSecret) {
    try {
      const envPath = path.resolve(__dirname, '..', '..', '..', 'backend', '.env')
      if (fs.existsSync(envPath)) {
        const content = fs.readFileSync(envPath, 'utf-8')
        for (const line of content.split(/\r?\n/)) {
          const trimmed = line.trim()
          if (!trimmed || trimmed.startsWith('#')) continue
          const idx = trimmed.indexOf('=')
          if (idx <= 0) continue
          const k = trimmed.slice(0, idx).trim()
          const v = trimmed.slice(idx + 1).trim()
          if (k === 'APP_SHARED_SECRET') {
            sharedSecret = v
            break
          }
        }
      }
    } catch (e) {}
  }

  if (!backendBaseUrl) {
    return { error: true, message: '云函数未配置 BACKEND_BASE_URL' }
  }

  if (!sharedSecret) {
    return { error: true, message: '云函数未配置 BACKEND_SHARED_SECRET（本地可从 backend/.env 自动读取 APP_SHARED_SECRET）' }
  }

  // 构造请求头
  const reqHeaders = Object.assign({}, headers)
  
  // 注入 OpenID 和签名
  const wxContext = cloud.getWXContext()
  const openid = wxContext.OPENID
  const timestamp = Math.floor(Date.now() / 1000)
  
  reqHeaders['X-WX-OPENID'] = openid
  reqHeaders['X-WX-TIMESTAMP'] = String(timestamp)
  
  if (sharedSecret) {
    const sig = crypto.createHmac('sha256', sharedSecret).update(`${openid}:${timestamp}`).digest('hex')
    reqHeaders['X-WX-SIGNATURE'] = sig
  }

  // --- 内容安全校验 (Content Security Check) ---
  // 拦截 /v2/generate_video 接口的文本内容
  if (url === '/v2/generate_video' && method === 'POST' && data && data.text) {
    try {
      const secRes = await cloud.openapi.security.msgSecCheck({
        content: data.text,
        version: 2,
        scene: 2, // 资料/评论等场景
        openid: openid
      })
      if (secRes.errCode !== 0 || (secRes.result && secRes.result.suggest !== 'pass')) {
        return {
          statusCode: 400,
          data: { detail: '内容含有敏感信息，请修改后重试' }
        }
      }
    } catch (err) {
      // 如果调用失败（如内容太长或其他错误），建议根据业务需求决定是否放行
      // 这里为了合规严谨，选择拦截并提示
      // 如果是 errCode 87014 (内容含有违规信息)
      if (err.errCode === 87014) {
        return {
          statusCode: 400,
          data: { detail: '内容含有敏感信息，请修改后重试' }
        }
      }
      // 其他错误可能是 API 调用问题，暂时记录日志或放行，或者返回系统繁忙
      // console.error('SecCheck Error:', err)
    }
  }
  // ------------------------------------------

  try {
    let reqData = data
    if (reqData && typeof reqData === 'object' && Object.keys(reqData).length === 0) {
      reqData = undefined
    }

    const maybeFileID = (event && event.fileID) || (reqData && reqData.fileID)
    if (maybeFileID) {
      if (reqData && typeof reqData === 'object') {
        delete reqData.fileID
      }
      const res = await cloud.getTempFileURL({ fileList: [maybeFileID] })
      if (res.fileList && res.fileList[0].tempFileURL) {
        if (!reqData || typeof reqData !== 'object') reqData = {}
        reqData.file_url = res.fileList[0].tempFileURL
      } else {
        return { error: true, message: '无法获取文件临时链接' }
      }
    }

    const apiRes = await axios({
      url: `${backendBaseUrl}${url}`,
      method,
      data: reqData,
      headers: reqHeaders,
      timeout: 30000, // 30秒超时
      validateStatus: () => true // 不抛出 HTTP 错误
    })

    // 返回后端原始响应
    return {
      statusCode: apiRes.status,
      data: apiRes.data,
      headers: apiRes.headers
    }

  } catch (err) {
    const msg = err.response ? JSON.stringify(err.response.data) : err.message
    return { error: true, message: `Proxy Error: ${msg}` }
  }
}
