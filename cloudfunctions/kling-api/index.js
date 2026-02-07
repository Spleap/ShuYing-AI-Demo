// cloudfunctions/kling-api/index.js
const cloud = require('wx-server-sdk')
const axios = require('axios')
const jwt = require('jsonwebtoken')

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV
})

// 生成 JWT Token
function encode_jwt_token(ak, sk) {
  const payload = {
    iss: ak,
    exp: Math.floor(Date.now() / 1000) + 1800,
    nbf: Math.floor(Date.now() / 1000) - 60
  }
  return jwt.sign(payload, sk, { algorithm: 'HS256', header: { typ: 'JWT', alg: 'HS256' } })
}

exports.main = async (event, context) => {
  const { action, avatarFileID, audioFileID, task_id } = event
  const accessKey = process.env.KLING_ACCESS_KEY || ''
  const secretKey = process.env.KLING_SECRET_KEY || ''
  const baseUrl = (process.env.KLING_BASE_URL || 'https://api-beijing.klingai.com/v1').replace(/\/+$/, '')

  if (!accessKey || !secretKey) {
    return { error: true, message: '云函数未配置 KLING_ACCESS_KEY/KLING_SECRET_KEY' }
  }

  const token = encode_jwt_token(accessKey, secretKey)
  const headers = {
    "Content-Type": "application/json",
    "Authorization": `Bearer ${token}`
  }

  // ----------------------------------------------------------------
  // 动作1：提交任务 (Create)
  // 极速模式：只负责搬运数据提交，不等待生成结果，通常耗时 < 2秒
  // ----------------------------------------------------------------
  if (action === 'createTask') {
    try {
      // 1. 并行下载文件 (极速)
      const [avatarRes, audioRes] = await Promise.all([
        cloud.downloadFile({ fileID: avatarFileID }),
        cloud.downloadFile({ fileID: audioFileID })
      ])

      // 2. 处理数据
      // 前端已压缩图片，直接转 Base64
      const imageBase64 = avatarRes.fileContent.toString('base64');
      
      // 音频不在云端转码：云函数环境无法稳定携带 ffmpeg 二进制
      // 约束为上传 mp3/wav（前端已限制）
      const audioBase64 = audioRes.fileContent.toString('base64');

      // 3. 调用 Kling API 提交
      const payload = {
        image: imageBase64,
        sound_file: audioBase64
      }

      // 设置短超时，反正只是提交任务，很快的
      const apiRes = await axios.post(`${baseUrl}/videos/avatar/image2video`, payload, {
        headers,
        timeout: 10000,
        validateStatus: () => true
      })
      
      if (apiRes.status !== 200) {
        return { error: true, message: typeof apiRes.data === 'string' ? apiRes.data : JSON.stringify(apiRes.data) }
      }

      if (apiRes.data.code !== 0) {
        return { error: true, message: JSON.stringify(apiRes.data) }
      }

      // 立即返回任务ID，让前端去慢慢轮询
      return { task_id: apiRes.data.data.task_id }

    } catch (err) {
      console.error(err)
      // 捕获 Axios 400/500 错误的详细响应
      if (err.response) {
        console.error('API Error Response:', err.response.data)
        const apiMsg = err.response.data && err.response.data.message
        if (apiMsg && apiMsg.toLowerCase().indexOf('audio format is invalid') > -1) {
          return { error: true, message: '音频格式不兼容：请上传 mp3 或 wav（优先推荐 mp3）。' }
        }
        return { error: true, message: `API Error: ${apiMsg || err.message}` }
      }
      return { error: true, message: err.message }
    }
  } 
  
  // ----------------------------------------------------------------
  // 动作2：检查状态 (Check)
  // 极速模式：只查一次立即返回，耗时 < 1秒
  // ----------------------------------------------------------------
  else if (action === 'checkStatus') {
    try {
      const url = `${baseUrl}/videos/avatar/image2video/${task_id}`
      const apiRes = await axios.get(url, { headers, timeout: 5000, validateStatus: () => true })
      
      if (apiRes.status !== 200) {
        return { status: 'error', message: typeof apiRes.data === 'string' ? apiRes.data : JSON.stringify(apiRes.data) }
      }

      if (apiRes.data.code !== 0) {
        return { status: 'failed', message: JSON.stringify(apiRes.data) }
      }
      
      const data = apiRes.data.data
      const status = data.task_status
      
      if (status === 'succeed') {
        return { 
          status: 'succeed', 
          videoUrl: data.task_result.videos[0].url 
        }
      } else if (status === 'failed') {
         return { status: 'failed', message: data.task_status_msg }
      } else {
        // processing 或 submitted
        return { status: status }
      }

    } catch (err) {
      return { status: 'error', message: err.message }
    }
  }

  return { error: true, message: 'Unknown action' }
}
