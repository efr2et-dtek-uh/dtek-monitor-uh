
import { SHUTDOWNS_PAGE, CITY, STREET } from "./src/constants.js"

if (!SHUTDOWNS_PAGE) {
  throw new Error("SHUTDOWNS_PAGE is not defined")
}

if (!CITY) {
  throw new Error("CITY is not defined")
}

if (!STREET) {
  throw new Error("STREET is not defined")
}

async function testFetch() {
  console.log("1. GET page:", SHUTDOWNS_PAGE)

  const pageResponse = await fetch(SHUTDOWNS_PAGE, {
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  })

  console.log("HTTP:", pageResponse.status)
  console.log("Final URL:", pageResponse.url)

  if (!pageResponse.ok) {
    throw new Error(`Page HTTP error: ${pageResponse.status}`)
  }

  const html = await pageResponse.text()

  console.log("HTML length:", html.length)

  const csrfToken = html.match(
    /<meta\b(?=[^>]*\bname=["']csrf-token["'])(?=[^>]*\bcontent=["']([^"']+)["'])[^>]*>/i
  )?.[1]

  if (!csrfToken) {
    throw new Error("CSRF token not found")
  }

  console.log("CSRF token: found")

  const setCookies = pageResponse.headers.getSetCookie?.() ?? []
  const cookies = setCookies
    .map(cookie => cookie.split(";")[0])
    .join("; ")

  console.log("Cookies:", setCookies.length)

  const formData = new URLSearchParams()

  formData.append("method", "getHomeNum")

  formData.append("data[0][name]", "city")
  formData.append("data[0][value]", CITY)

  formData.append("data[1][name]", "street")
  formData.append("data[1][value]", STREET)

  formData.append("data[2][name]", "updateFact")
  formData.append("data[2][value]", new Date().toLocaleString("uk-UA"))

  const ajaxUrl = new URL("/ua/ajax", pageResponse.url)

  console.log("2. POST AJAX:", ajaxUrl.href)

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

  console.log("HTTP:", ajaxResponse.status)
  console.log("Content-Type:", ajaxResponse.headers.get("content-type"))

  const responseText = await ajaxResponse.text()

  console.log("Response length:", responseText.length)

  if (!ajaxResponse.ok) {
    console.log("Response preview:", responseText.slice(0, 1000))
    throw new Error(`AJAX HTTP error: ${ajaxResponse.status}`)
  }

  let data

  try {
    data = JSON.parse(responseText)
  } catch {
    console.log("Response preview:", responseText.slice(0, 1000))
    throw new Error("AJAX response is not valid JSON")
  }

  console.log("3. JSON parsed successfully")
  console.log(JSON.stringify(data, null, 2))
}

testFetch().catch(error => {
  console.error("TEST FAILED:", error)
  process.exitCode = 1
})
