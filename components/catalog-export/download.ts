/** Descarga el archivo de una respuesta del API, o tira el mensaje de error del servidor. */
export async function downloadFromResponse(res: Response, fallbackName: string) {
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    throw new Error(body?.error ?? `Error ${res.status}`)
  }
  const disposition = res.headers.get("Content-Disposition") ?? ""
  const match = /filename\*=UTF-8''([^;]+)/i.exec(disposition) ?? /filename="([^"]+)"/i.exec(disposition)
  const fileName = match ? decodeURIComponent(match[1]) : fallbackName
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return fileName
}
