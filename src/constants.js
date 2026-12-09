import path from "node:path"

export const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, CITY, STREET, HOUSE } =
  process.env

export const SHUTDOWNS_PAGE = "https://www.dtek-krem.com.ua/ua/shutdowns"

export const LAST_MESSAGE_FILE = path.resolve("artifacts", `last-message.json`)

export const POWER_STATE_FILE = path.join(path.dirname(LAST_MESSAGE_FILE), "power-state.json")

export const SCHEDULE_STATE_FILE = path.join(path.dirname(LAST_MESSAGE_FILE), "schedule-state.json")
