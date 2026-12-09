import fs from "node:fs"
import path from "node:path"

import { LAST_MESSAGE_FILE, POWER_STATE_FILE, SCHEDULE_STATE_FILE } from "./constants.js"

export function capitalize(str) {
  if (typeof str !== "string") return ""
  return str[0].toUpperCase() + str.slice(1).toLowerCase()
}

export function loadLastMessage() {
  if (!fs.existsSync(LAST_MESSAGE_FILE)) return null

  const lastMessage = JSON.parse(
    fs.readFileSync(LAST_MESSAGE_FILE, "utf8").trim()
  )

  /*
  if (lastMessage?.date) {
    const messageDay = new Date(lastMessage.date * 1000).toLocaleDateString(
      "en-CA",
      { timeZone: "Europe/Kyiv" }
    )
    const today = new Date().toLocaleDateString("en-CA", {
      timeZone: "Europe/Kyiv",
    })

    if (messageDay < today) {
      deleteLastMessage()
      return null
    }
  }
  */

  return lastMessage
}

export function saveLastMessage({ date, message_id, start_date, end_date, reason, cancelled } = {}) {
  fs.mkdirSync(path.dirname(LAST_MESSAGE_FILE), { recursive: true })
  fs.writeFileSync(
    LAST_MESSAGE_FILE,
    JSON.stringify({
      message_id,
      date,
      start_date,
      end_date,
      reason,
      cancelled: cancelled || undefined,
    })
  )
}

export function deleteLastMessage() {
  fs.rmSync(path.dirname(LAST_MESSAGE_FILE), { recursive: true })
}

export function getCurrentTime() {
  const now = new Date()

  const date = now.toLocaleDateString("uk-UA", {
    timeZone: "Europe/Kyiv",
  })

  const time = now.toLocaleTimeString("uk-UA", {
    timeZone: "Europe/Kyiv",
    hour: "2-digit",
    minute: "2-digit",
  })

  return `${time} ${date}`
}

// ---- состояние света (новая логика) ----
export function loadPowerState() {
  const empty = { offset: 0, lastStateId: 0, power: null, off: null, work: null }
  if (!fs.existsSync(POWER_STATE_FILE)) return empty
  try {
    return { ...empty, ...JSON.parse(fs.readFileSync(POWER_STATE_FILE, "utf8")) }
  } catch {
    return empty
  }
}

export function savePowerState(state) {
  fs.mkdirSync(path.dirname(POWER_STATE_FILE), { recursive: true })
  fs.writeFileSync(POWER_STATE_FILE, JSON.stringify(state))
}

// ---- состояние расписания ----
export function loadScheduleState() {
  if (!fs.existsSync(SCHEDULE_STATE_FILE)) return null

  try {
    return JSON.parse(fs.readFileSync(SCHEDULE_STATE_FILE, "utf8"))
  } catch {
    return null
  }
}

export function saveScheduleState(state) {
  if (!state) {
    fs.rmSync(SCHEDULE_STATE_FILE, { force: true })
    return
  }

  fs.mkdirSync(path.dirname(SCHEDULE_STATE_FILE), { recursive: true })
  fs.writeFileSync(SCHEDULE_STATE_FILE, JSON.stringify(state))
}
