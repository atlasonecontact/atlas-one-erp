// Achica la foto en el navegador antes de subirla (una de celular pesa varios MB).
export async function shrinkPhoto(file: File, max = 1000): Promise<{ blob: Blob; ext: string }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("el navegador no pudo procesar la imagen")
  ctx.fillStyle = "#fff" // los PNG transparentes quedarían negros en JPG
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82))
  if (!blob) throw new Error("no se pudo convertir la imagen")
  return { blob, ext: "jpg" }
}
