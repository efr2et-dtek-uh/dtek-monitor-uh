import { chromium } from "playwright"

import {
  TELEGRAM_BOT_TOKEN,
  TELEGRAM_CHAT_ID,
  CITY,
  STREET,
  HOUSE,
  SHUTDOWNS_PAGE,
} from "./constants.js"

import {
  capitalize,
  deleteLastMessage,
  getCurrentTime,
  loadLastMessage,
  saveLastMessage,
  loadPowerState,
  savePowerState,
  loadScheduleState,
  saveScheduleState,
} from "./helpers.js"

async function getInfo() {
  console.log("🌀 Getting info...")

  const browser = await chromium.launch({ headless: true })
  const browserPage = await browser.newPage()

  try {
    await browserPage.goto(SHUTDOWNS_PAGE, {
      waitUntil: "domcontentloaded",
      timeout: 60000
    })

    let csrfTokenTag
    try {
      csrfTokenTag = await browserPage.waitForSelector(
        'meta[name="csrf-token"]',
        {
          state: "attached",
          timeout: 60000,
        }
      )
    } catch (error) {
      console.log("🔴 DTEK page diagnostics:", {
        url: browserPage.url(),
        title: await browserPage.title().catch(() => "unknown"),
        status: browserPage.url() === SHUTDOWNS_PAGE
          ? "check page content"
          : "redirected",
        body: (await browserPage.locator("body")
          .innerText().catch(() => "")).slice(0, 1000),
      })
      throw error
    }
    const csrfToken = await csrfTokenTag.getAttribute("content")

    const info = await browserPage.evaluate(
      async ({ CITY, STREET, csrfToken }) => {
        const formData = new URLSearchParams()
        formData.append("method", "getHomeNum")
        formData.append("data[0][name]", "city")
        formData.append("data[0][value]", CITY)
        formData.append("data[1][name]", "street")
        formData.append("data[1][value]", STREET)
        formData.append("data[2][name]", "updateFact")
        formData.append("data[2][value]", new Date().toLocaleString("uk-UA"))

        const response = await fetch("/ua/ajax", {
          method: "POST",
          headers: {
            "x-requested-with": "XMLHttpRequest",
            "x-csrf-token": csrfToken,
          },
          body: formData,
        })
        return await response.json()
      },
      { CITY, STREET, csrfToken }
    )

    console.log("✅ Getting info finished.")
    return info
  } catch (error) {
    throw Error(`❌ Getting info failed: ${error.message}`)
  } finally {
    await browser.close()
  }
}


async function getInfoFetch() {
  console.log("🌀 Getting info...")

  try {
    // Получаем страницу ДТЭК и CSRF-токен
    let pageResponse
    let html
  
    const delays = [3000, 7000, 15000]
  
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      pageResponse = await fetch(SHUTDOWNS_PAGE, {
        redirect: "follow",
        signal: AbortSignal.timeout(15000),
      })
  
      if (!pageResponse.ok) {
        throw Error(`Page HTTP error: ${pageResponse.status}`)
      }
  
      html = await pageResponse.text()
  
      if (!/_Incapsula_Resource|robots["']\s+content=["']noindex,nofollow/i.test(html)) {
        break
      }
  
      if (attempt === delays.length) {
        throw Error("DTEK request blocked by Incapsula after 4 attempts")
      }
  
      console.log(`⚠️ Incapsula block, retry ${attempt + 1}/3 in ${delays[attempt] / 1000}s`)
      await new Promise(resolve => setTimeout(resolve, delays[attempt]))
    }
  
    const csrfToken = html.match(
      /<meta\b(?=[^>]*\bname=["']csrf-token["'])(?=[^>]*\bcontent=["']([^"']+)["'])[^>]*>/i
    )?.[1]

    

    if (!csrfToken) {
      const title = html.match(/<title[^>]*>(.*?)<\/title>/i)?.[1]?.trim()
    
      console.error("🔎 DTEK response:", {
        status: pageResponse.status,
        url: pageResponse.url,
        contentType: pageResponse.headers.get("content-type"),
        contentLength: html.length,
        title: title || null,
        hasCaptcha: /captcha|cloudflare|challenge/i.test(html),
        hasCsrfTag: /csrf-token/i.test(html),
        bodyPreview: html.slice(0, 1000)
      })
    
      throw Error("CSRF token not found")
    }

    // Получаем cookies, установленные сервером
    const setCookies = pageResponse.headers.getSetCookie?.() ?? []
    const cookies = setCookies
      .map(cookie => cookie.split(";")[0])
      .join("; ")

    // Формируем AJAX-запрос
    const formData = new URLSearchParams()

    formData.append("method", "getHomeNum")
    formData.append("data[0][name]", "city")
    formData.append("data[0][value]", CITY)
    formData.append("data[1][name]", "street")
    formData.append("data[1][value]", STREET)
    formData.append("data[2][name]", "updateFact")
    formData.append("data[2][value]", new Date().toLocaleString("uk-UA"))

    const ajaxUrl = new URL("/ua/ajax", pageResponse.url)

    const ajaxResponse = await fetch(ajaxUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded;charset=UTF-8",
        "x-requested-with": "XMLHttpRequest",
        "x-csrf-token": csrfToken,
        "referer": pageResponse.url,
        "origin": new URL(pageResponse.url).origin,
        ...(cookies ? { cookie: cookies } : {}),
      },
      body: formData,
      signal: AbortSignal.timeout(15000),
    })

    if (!ajaxResponse.ok) {
      throw Error(`AJAX HTTP error: ${ajaxResponse.status}`)
    }

    const info = await ajaxResponse.json()

    if (!info?.result || !info?.data) {
      throw Error("Invalid DTEK response")
    }

    console.log("✅ Getting info finished.")

    return info

  } catch (error) {
    throw Error(`❌ Getting info failed: ${error.message}`)
  }
}

function checkIsLastMessage(lastMessage) {
  const isLastMessage = lastMessage?.message_id && lastMessage?.start_date &&
      lastMessage?.end_date && lastMessage?.reason?.trim()

  return isLastMessage
}

function formatDateRange(start_date, end_date) {
    const parse = str => {
        const [time, date] = str.split(' ')
        const [day, month, year] = date.split('.')
        return { time, day, month, year }
    };

    const start = parse(start_date)
    const end = parse(end_date)

    if (start.day === end.day &&
        start.month === end.month &&
        start.year === end.year) {
        return `${start.time} - ${end.time}`
    }

    if (start.year === end.year) {
        return `${start.time} ${start.day}.${start.month} - ${end.time} ${end.day}.${end.month}`
    }

    return `${start.time} ${start.day}.${start.month}.${start.year} - ${end.time} ${end.day}.${end.month}.${end.year}`
}

function formatDateRelate(full_date, relate_date) {
    const parse = str => {
        const [time, date] = str.split(' ')
        const [day, month, year] = date.split('.')
        return { time, day, month, year }
    };

    const full_obj = parse(full_date)
    const relate_obj = parse(relate_date)

    if (full_obj.day === relate_obj.day &&
        full_obj.month === relate_obj.month &&
        full_obj.year === relate_obj.year) {
        return `${full_obj.time}`
    }

    if (full_obj.year === relate_obj.year) {
        return `${full_obj.time} ${full_obj.day}.${full_obj.month}`
    }

    return `${full_obj.time} ${full_obj.day}.${full_obj.month}.${full_obj.year}`
}

function formatWorkEnd(end_date, currentTimestamp) {
  const parse = str => {
    const match = /^(\d{2}:\d{2}) (\d{2})\.(\d{2})\.(\d{4})$/.exec(str || "")

    if (!match) return null

    return {
      time: match[1],
      day: match[2],
      month: match[3],
      year: match[4],
    }
  }

  const end = parse(end_date)
  const current = parse(currentTimestamp)

  if (!end || !current) return ""

  if (
    end.day === current.day &&
    end.month === current.month &&
    end.year === current.year
  ) {
    return end.time
  }

  if (end.year === current.year) {
    return `${end.day}.${end.month} ${end.time}`
  }

  return `${end.day}.${end.month}.${end.year} ${end.time}`
}

function checkIsOutage(info) {
  console.log("🌀 Checking power outage...")

  if (!info?.data) {
    throw Error("❌ Power outage info missed.")
  }

  const { sub_type, start_date, end_date, type } = info?.data?.[HOUSE] || {}
  const isOutageDetected = Boolean(sub_type || start_date || end_date || type)

  isOutageDetected
    ? console.log("🚨 Power outage detected!")
    : console.log("⚡️ No power outage!")

  return isOutageDetected
}

function checkIsScheduled(info) {
  console.log("🌀 Checking whether power outage scheduled...")

  if (!info?.data) {
    throw Error("❌ Emergency power outage info missed.")
  }

  const sub_type = info?.data?.[HOUSE]?.sub_type || ""
  const isScheduled =
    !sub_type.toLowerCase().includes("авар") &&
    !sub_type.toLowerCase().includes("екст")

  isScheduled
    ? console.log("🗓️ Power outage scheduled!")
    : console.log("⚠️ Power outage not scheduled!")

  return isScheduled
}

function generateOutageMessage(info) {
  console.log("🌀 Generating outage message...")

  const { sub_type, start_date, end_date } = info?.data?.[HOUSE] || {}
  const { updateTimestamp } = info || {}

  const reason = capitalize(sub_type)

  return {
    text: [
      `⚡️ <b>Зафіксовано відключення:</b>`,
      "",
      `🪫 Час початку - ${start_date}`,
      `🔌 Орієнтовний час відновлення - ${end_date}`,
      "",
      `⚠️ <i>${reason}.</i>`,
      "",
      `🔄 <i>Дата оновлення інформації – ${updateTimestamp}</i>`,
      `💬 <i>Дата оновлення повідомлення – ${getCurrentTime()}</i>`
    ].join("\n"),
    start_date: start_date,
    end_date: end_date,
    reason: reason
  }
}

function generateShortOutageMessage(info) {
  console.log("🌀 Generating short outage message...")

  const { sub_type, start_date, end_date } = info?.data?.[HOUSE] || {}
  const { updateTimestamp } = info || {}
  const reason = capitalize(sub_type)
  
  const currentTimestamp = getCurrentTime()
  const range_date = formatDateRange(start_date, end_date)
  const dtek_date = formatDateRelate(updateTimestamp, currentTimestamp)
  const current_date = formatDateRelate(currentTimestamp, currentTimestamp)

  return {
    text: [
      `⚠️ <b>${reason}.</b>`,
      `🕚 <i>Орієнтовний час: ${range_date}</i>`,
      `🔄 <i>Оновлено: ${dtek_date}</i>`
    ].join("\n"),
    start_date: start_date,
    end_date: end_date,
    reason: reason
  }
}

function generateCancelMessage(info, lastMessage) {
  console.log("🌀 Generating cancel message...")

  if ( checkIsLastMessage(lastMessage) ) {
    const { updateTimestamp } = info || {}
    const start_date = lastMessage?.start_date
    const end_date = lastMessage?.end_date
    const reason = capitalize(lastMessage?.reason)
  
    return {
      text: [
        `<s>⚡️ <b>Зафіксовано відключення:</b></s>`,
        "",
        `<s>🪫 Час початку - ${start_date}</s>`,
        `<s>🔌 Орієнтовний час відновлення - ${end_date}</s>`,
        "",
        `<s>⚠️ <i>${reason}.</i></s>`,
        "",
        `🔄 <i>Дата оновлення інформації – ${updateTimestamp}</i>`,
        `💬 <i>Дата оновлення повідомлення – ${getCurrentTime()}</i>`
      ].join("\n"),
      start_date: start_date,
      end_date: end_date,
      reason: reason,
      cancelled: true
    }
  } else {
     console.log("🔴 Missing last message.")
  }
}

function generateShortCancelMessage(info, lastMessage) {
  console.log("🌀 Generating short cancel message...")

  if ( checkIsLastMessage(lastMessage) ) {
    const { updateTimestamp } = info || {}
    const start_date = lastMessage?.start_date
    const end_date = lastMessage?.end_date
    const reason = capitalize(lastMessage?.reason)
    
    const currentTimestamp = getCurrentTime()
    const range_date = formatDateRange(start_date, end_date)
    const dtek_date = formatDateRelate(updateTimestamp, currentTimestamp)
    const current_date = formatDateRelate(currentTimestamp, currentTimestamp)
    
  
    return {
      text: [
      	`<s>⚠️ <b>${reason}.</b></s>`,
      	`<s>🕚 <i>Орієнтовний час: ${range_date}</i></s>`,
        `🔄 <i>Скасовано: ${dtek_date}</i>`
    	].join("\n"),
      start_date: start_date,
      end_date: end_date,
      reason: reason,
      cancelled: true
    }
  } else {
     console.log("🔴 Missing last message.")
  }
}

function generateBlankMessage(info) {
  console.log("🌀 Generating blank message...")

  const currentTime = getCurrentTime()
  const { updateTimestamp } = info || {}
  const reason = `Інформація про відключення відсутня`
  
  return {
    text: [
      `⚡️ <b>Наразі, без екстрених відключень:</b>`,
      "",
      `⚠️ <i>Якщо в даний момент у вас відсутнє світло, імовірно виникла аварійна ситуація. Перевірте інформацію через 15 хвилин на сайті ДТЕК.
У разі відсутності світла у зоні, що гарантує його наявність (на графіку – білий колір), оформіть заявку на сайті ДТЕК.</i>`,
      "",
      `🔄 <i>Дата оновлення інформації – ${updateTimestamp}</i>`,
      `💬 <i>Дата оновлення повідомлення – ${currentTime}</i>`
    ].join("\n"),
    start_date: `0`,
    end_date: `0`,
    reason: reason
  }
}

async function sendNotification(message, lastMessage) {
  if (!TELEGRAM_BOT_TOKEN) throw Error("❌ Missing telegram bot token.")
  if (!TELEGRAM_CHAT_ID) throw Error("❌ Missing telegram chat id.")

  console.log("🌀 Sending notification...")

  const canEdit =
    lastMessage?.message_id &&
    !lastMessage?.cancelled &&
    message?.start_date === lastMessage?.start_date &&
    message?.end_date === lastMessage?.end_date &&
    message?.reason?.trim() === lastMessage?.reason?.trim()

  try {
    const response = await fetch(
      `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${canEdit ? "editMessageText" : "sendMessage"}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: TELEGRAM_CHAT_ID,
          text: message?.text ?? undefined,
          parse_mode: "HTML",
          message_id: canEdit ? lastMessage.message_id : undefined,
        }),
      }
    )

    const data = await response.json()

    if (!response.ok) {
      if (data?.error_code === 400 && data?.description?.includes("message is not modified")) {
        console.log("ℹ️ Telegram: message not modified, skipping")
        return
      }
      console.error("🪲 Telegram API error:", JSON.stringify(data, null, 2))
    } else {
      saveLastMessage({ ...data.result, ...message })
      console.log("🟢 Notification sent.")
      //console.log("🪲 Telegram API response:", JSON.stringify(data, null, 2));
    }
  } catch (error) {
    console.log("🔴 Notification not sent.", error.message)
    saveLastMessage()
  }
}

async function sendCancelReplay(lastMessage) {
  if (!TELEGRAM_BOT_TOKEN)
    throw Error("❌ Missing telegram bot token or chat id.")
  if (!TELEGRAM_CHAT_ID) throw Error("❌ Missing telegram chat id.")

  if ( checkIsLastMessage(lastMessage) ) {
    console.log("🌀 Sending cancel replay...")
    
    try {
      const response = await fetch(
        `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: TELEGRAM_CHAT_ID,
            text: [
              `🔌 <b>Наразі, без екстрених відключень:</b>`,
              "",
            `⚠️ <i>Якщо в даний момент у вас відсутнє світло, імовірно виникла аварійна ситуація. Перевірте інформацію через 15 хвилин на сайті ДТЕК.
У разі відсутності світла у зоні, що гарантує його наявність (на графіку – білий колір), оформіть заявку на сайті ДТЕК.</i>`
            ].join("\n"),
            parse_mode: "HTML",
            reply_to_message_id: lastMessage.message_id,
          }),
        }
      )
  
      console.log("🟢 Cancel replay sent.")
    } catch (error) {
      console.log("🔴 Cancel replay not sent.", error.message) 
    }
  } else {
      console.log("🌀 Missing notification message.")
  }
  saveLastMessage()
}

async function clearTGQueue() {
  if (!TELEGRAM_BOT_TOKEN)
    throw Error("❌ Missing telegram bot token or chat id.")
  if (!TELEGRAM_CHAT_ID) throw Error("❌ Missing telegram chat id.")
  
  const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates`);
  const data = await res.json();

  if (!data.ok || data.result.length === 0) {
    console.log("🟢 TG Queue empty");
    return;
  }

  const lastId = data.result[data.result.length - 1].update_id;
  await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getUpdates?offset=${lastId + 1}`);

  console.log("🟢 Clear TG Queue to update_id:", lastId);
}

async function runLegacy(info) {
  const lastMessage = loadLastMessage() || {}
  const hasEmergency = checkIsOutage(info) && !checkIsScheduled(info)

  if (hasEmergency) {
    //await clearTGQueue()
    await sendNotification(generateShortOutageMessage(info), lastMessage)
  } else if (checkIsLastMessage(lastMessage) && !lastMessage.cancelled) {
    //await clearTGQueue()
    await sendNotification(generateShortCancelMessage(info, lastMessage), lastMessage)
    //await sendCancelReplay(lastMessage)
  }
}

// ---------- Telegram helpers ----------
async function tg(method, params) {
  const response = await fetch(
    `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    }
  )
  return { ok: response.ok, data: await response.json() }
}

function isTargetChat(chat) {
  const id = String(TELEGRAM_CHAT_ID).toLowerCase()
  return (
    String(chat?.id) === id ||
    (chat?.username && `@${chat.username}`.toLowerCase() === id)
  )
}

// ---------- Расписание отключений ----------

function getScheduleContent(post) {
  if (post?.text?.includes("Графік відключень")) {
    return {
      isCaption: false,
      base: post.text,
      entities: post.entities || [],
    }
  }

  if (post?.caption?.includes("Графік відключень")) {
    return {
      isCaption: true,
      base: post.caption,
      entities: post.caption_entities || [],
    }
  }

  return null
}

function applyScheduleUpdate(schedule, update) {
  const post = update.channel_post || update.edited_channel_post

  if (!post || !isTargetChat(post.chat)) return schedule

  const content = getScheduleContent(post)

  if (content) {
    // Игнорируем собственное редактирование сообщения.
    if (
      schedule?.message_id === post.message_id &&
      schedule.sentText === content.base
    ) {
      return schedule
    }

    console.log("📅 Schedule received:", {
      message_id: post.message_id,
      isCaption: content.isCaption,
    })

    return {
      message_id: post.message_id,
      ...content,
      sentText: null,
      sentEntities: null,
    }
  }

  // Отслеживаемое сообщение отредактировали и удалили из него расписание.
  if (
    update.edited_channel_post &&
    schedule?.message_id === post.message_id
  ) {
    console.log("🗑️ Schedule message no longer contains schedule.")
    return null
  }

  return schedule
}

function renderSchedule(schedule) {
  const text = schedule.base
  const lines = text.split("\n")
  const entities = [...(schedule.entities || [])]

  const current = /^(\d{2}):(\d{2}) (\d{2})\.(\d{2})\.(\d{4})$/.exec(
    getCurrentTime()
  )

  if (!current) return { text, entities }

  const now = Date.UTC(
    Number(current[5]),
    Number(current[4]) - 1,
    Number(current[3]),
    Number(current[1]),
    Number(current[2])
  )

  let sectionDate = null
  let offset = 0

  for (const line of lines) {
    const header = /Світло\s+(сьогодні|завтра),\s*(\d{2})\.(\d{2})/i.exec(line)

    if (header) {
      const dayOffset = header[1].toLowerCase() === "завтра" ? 1 : 0

      const expectedDate = new Date(
        Date.UTC(
          Number(current[5]),
          Number(current[4]) - 1,
          Number(current[3]) + dayOffset
        )
      )

      const day = Number(header[2])
      const month = Number(header[3])

      // Подбираем год по ближайшей дате к сегодняшнему/завтрашнему дню.
      const candidates = [-1, 0, 1].map(year => {
        const date = Date.UTC(
          expectedDate.getUTCFullYear() + year,
          month - 1,
          day
        )

        return {
          date,
          distance: Math.abs(date - expectedDate.getTime()),
        }
      })

      candidates.sort((a, b) => a.distance - b.distance)
      sectionDate = candidates[0].date
    }
    
    const interval = /^[🔦💡]\s*(\d{2}):(\d{2})\s*-\s*(\d{2}):(\d{2})/u.exec(
      line
    )

    if (sectionDate !== null && interval) {
      const startHour = Number(interval[1])
      const startMinute = Number(interval[2])
      const endHour = Number(interval[3])
      const endMinute = Number(interval[4])

      const start = sectionDate +
        (startHour * 60 + startMinute) * 60000

      let end

      if (endHour === 24 && endMinute === 0) {
        end = sectionDate + 86400000
      } else {
        end = sectionDate +
          (endHour * 60 + endMinute) * 60000

        if (end <= start) {
          end += 86400000
        }
      }

      if (end <= now && line.length) {
        entities.push({
          type: "strikethrough",
          offset,
          length: line.length,
        })
      }
    }

    offset += line.length + 1
  }

  return { text, entities }
}


async function applySchedule(schedule) {
  if (!schedule?.base || !schedule.message_id) return

  const { text, entities } = renderSchedule(schedule)

  // Не редактируем сообщение, если текст и форматирование не изменились.
  if (
    text === schedule.sentText &&
    JSON.stringify(entities) === JSON.stringify(schedule.sentEntities)
  ) {
    return
  }

  const method = schedule.isCaption
    ? "editMessageCaption"
    : "editMessageText"

  const params = {
    chat_id: TELEGRAM_CHAT_ID,
    message_id: schedule.message_id,
    ...(schedule.isCaption
      ? { caption: text, caption_entities: entities }
      : { text, entities }),
  }

  console.log("🌀 Updating schedule message...")

  const { ok, data } = await tg(method, params)

  if (ok || data?.description?.includes("message is not modified")) {
    schedule.sentText = text
    schedule.sentEntities = entities

    saveScheduleState(schedule)

    console.log("🟢 Schedule message updated.")
  } else if (data?.description?.includes("message to edit not found")) {
    console.log("🗑️ Schedule message not found. Clearing stale state.")
    saveScheduleState(null)
  } else {
    console.error("🪲 Schedule Telegram API error:", JSON.stringify(data, null, 2))
  }
}

// ---------- Состояние света по сообщениям канала ----------
// Учитываем только посты, начинающиеся с эмоджи (🔴 или 🟢) + фраза 
// (апостроф в «з'явилося» бывает разный: ' ’ ʼ `). Остальные игнорируются.
const OFF_RE = /^🔴.*світло\s+зникло/i
const ON_RE = /^🟢.*світло\s+з['’ʼ`]явилося/i

function applyUpdate(state, update) {
  const post = update.channel_post || update.edited_channel_post
  if (!post?.text || !isTargetChat(post.chat)) return

  const firstLine = post.text.trimStart().split("\n")[0]
  const kind = OFF_RE.test(firstLine) ? "off" : ON_RE.test(firstLine) ? "on" : null
  if (!kind) return
  if (post.message_id < state.lastStateId) return // правка старого сообщения

  if (kind === "off") {
    // эхо нашей собственной правки: игнорируем
    if (state.off?.message_id === post.message_id && post.text === state.off.sentText) return
    
    if (state.off?.message_id !== post.message_id) {
      // новое отключение
      state.power = "off"
      state.work = null
      state.off = { message_id: post.message_id }
    }
    // новый пост или внешняя правка: запоминаем актуальный текст
    state.off.base = post.text
    state.off.entities = post.entities || []
    state.off.sentText = null
  } else {
    state.power = "on"
  }

  state.lastStateId = post.message_id
}

async function syncPowerState(state) {
  console.log("🌀 Syncing power state from channel...")

  let schedule = loadScheduleState()

  try {
    while (true) {
      let response
      let lastError

      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          response = await tg("getUpdates", {
            offset: state.offset || undefined,
            limit: 100,
            timeout: 0,
            allowed_updates: ["channel_post", "edited_channel_post"],
          })
          lastError = null
          break
        } catch (error) {
          lastError = error
          console.log(`⚠️ Telegram fetch failed (${attempt}/3): ${error.message}`)

          if (attempt < 3) {
            await new Promise(resolve => setTimeout(resolve, 5000))
          }
        }
      }

      if (lastError) {
        throw lastError
      }

      const { ok, data } = response

      if (!ok) {
        throw new Error(`getUpdates failed: ${data?.description || "unknown error"}`)
      }

      if (!data.result.length) {
        console.log(`ℹ️ getUpdates: пусто (offset=${state.offset})`)
        break
      }

      for (const update of data.result) {
        const post = update.channel_post || update.edited_channel_post
      /**
        console.log("📨 Telegram update:", {
          update_id: update.update_id,
          type: update.channel_post
            ? "channel_post"
            : update.edited_channel_post
              ? "edited_channel_post"
              : "other",
          message_id: post?.message_id,
          chat_id: post?.chat?.id,
          target: post ? isTargetChat(post.chat) : false,
          text: (post?.text || post?.caption || "").slice(0, 100),
        })
      **/
        console.log(`📨 Получено обновление Telegram: ${update.update_id}`)
        
        applyUpdate(state, update)
        schedule = applyScheduleUpdate(schedule, update)
        state.offset = update.update_id + 1
      }
    }
  } catch (error) {
    console.log("🔴 Sync failed:", error.message)
    throw error
  }

  saveScheduleState(schedule)

  console.log(`🔎 Power state: ${state.power ?? "unknown"}`)

  return state
}

// ---------- Строка про работы внутри сообщения «Світло зникло» ----------
const WORK_LINE_RE = /^⚠️.*\(\d{2}:\d{2}\)\s*$/

function renderOffMessage(off, work) {
  // Удаляем предыдущие строки работ и пересчитываем сущности
  const lines = off.base.split("\n")
  const keptLines = []
  const segments = []

  let sourceOffset = 0
  let targetOffset = 0

  for (const line of lines) {
    if (!WORK_LINE_RE.test(line.trim())) {
      if (keptLines.length) targetOffset += 1

      segments.push({
        start: sourceOffset,
        end: sourceOffset + line.length,
        newStart: targetOffset,
      })

      keptLines.push(line)
      targetOffset += line.length
    }

    sourceOffset += line.length + 1
  }

  const base = keptLines.join("\n")

  const rangeDate = work.endDate
    ? formatWorkEnd(work.endDate, getCurrentTime())
    : ""

  const forecast = rangeDate
    ? ` до ${rangeDate}.`
    : ""

  const line = `⚠️ ${work.reason}${forecast} (${work.updated})`
  const insert = `\n${line}`

  const match = base.match(/^.*Воно було.*$/m)
  const idx = match ? match.index + match[0].length : base.length

  // Переносим сущности из сохранённых частей исходного текста
  const mappedEntities = (off.entities || []).flatMap(e => {
    const end = e.offset + e.length

    const startSegment = segments.find(s =>
      e.offset >= s.start && e.offset <= s.end
    )

    const endSegment = segments.find(s =>
      end >= s.start && end <= s.end
    )

    if (!startSegment || !endSegment) return []

    const start = startSegment.newStart + e.offset - startSegment.start
    const finish = endSegment.newStart + end - endSegment.start

    if (finish <= start) return []

    return [{
      ...e,
      offset: start,
      length: finish - start,
    }]
  })

  // Сдвигаем сущности с учётом вставленной строки
  const entities = mappedEntities.map(e => {
    if (e.offset >= idx) {
      return { ...e, offset: e.offset + insert.length }
    }

    if (e.offset + e.length > idx) {
      return { ...e, length: e.length + insert.length }
    }

    return e
  })

  // Жирное форматирование прогнозируемого окончания
  if (rangeDate) {
    entities.push({
      type: "bold",
      offset: idx + 1 + line.indexOf(rangeDate),
      length: rangeDate.length
    })
  }

  // Моноширинное время обновления
  const time = `(${work.updated})`

  entities.push({
    type: "code",
    offset: idx + 1 + line.length - time.length,
    length: time.length
  })

  if (work.struck) {
    entities.push({
      type: "strikethrough",
      offset: idx + 1,
      length: line.length
    })
  }

  return {
    text: base.slice(0, idx) + insert + base.slice(idx),
    entities
  }
}

async function applyWork(state) {
  const { off, work } = state
  if (!off?.base || !work) return

  const { text, entities } = renderOffMessage(off, work)
  if (text === off.sentText) return // уже актуально, не трогаем

  console.log("🌀 Updating power-off message...")
  const { ok, data } = await tg("editMessageText", {
    chat_id: TELEGRAM_CHAT_ID,
    message_id: off.message_id,
    text,
    entities,
  })

  if (ok || data?.description?.includes("message is not modified")) {
    off.sentText = text
    console.log("🟢 Power-off message updated.")
  } else {
    console.error("🪲 Telegram API error:", JSON.stringify(data, null, 2))
  }
}

async function runPowerFlow(info) {
  if (!TELEGRAM_BOT_TOKEN) throw Error("❌ Missing telegram bot token.")
  if (!TELEGRAM_CHAT_ID) throw Error("❌ Missing telegram chat id.")

  const state = await syncPowerState(loadPowerState())
  
  await applySchedule(loadScheduleState())

  const hasWork = checkIsOutage(info) && !checkIsScheduled(info)
  const now = getCurrentTime()
  const updated = info?.updateTimestamp
    ? formatDateRelate(info.updateTimestamp, now)
    : formatDateRelate(now, now)

  if (state.power === "off" && state.off) {
    if (hasWork) {
      state.work = {
        reason: capitalize(info.data[HOUSE].sub_type),
        updated,
        endDate: info?.data?.[HOUSE]?.end_date,
        struck: false,
      }
    } else if (state.work && !state.work.struck) {
      // работы закончились, но света ещё нет: зачёркиваем один раз
      state.work = { ...state.work, updated, struck: true }
    }
  } else if (state.power === "on" && state.work && !state.work.struck) {
    // свет появился: закрываем строку про работы один раз
    state.work = { ...state.work, updated, struck: true }
  }

  await applyWork(state)
  savePowerState(state)
}

async function run() {
  const info = await getInfo()
  await runPowerFlow(info)
  // await runLegacy(info)
}

run().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})

