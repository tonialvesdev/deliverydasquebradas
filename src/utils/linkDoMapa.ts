/**
 * Ponto (latitude, longitude) tirado de um link do Google Maps ou de coordenadas coladas pela loja:
 * "https://www.google.com/maps/place/.../@-22.9137,-43.3473,17z/data=...!3d-22.91!4d-43.34",
 * "https://maps.google.com/?q=-22.91,-43.34", "-22.9137, -43.3473". Link curto (maps.app.goo.gl) não tem
 * o ponto: o servidor segue o redirecionamento antes (rota /api/geocoding/map-link).
 */
export function pointFromMapLink(text: string): [number, number] | null {
  const value = decodeURIComponent(String(text ?? '').trim()).replace(/\+/g, ' ');
  const number = String.raw`(-?\d{1,3}(?:\.\d+)?)`;
  const patterns = [
    // O ponto marcado (!3d lat !4d lng) vale mais que o centro da tela (@lat,lng).
    new RegExp(String.raw`!3d${number}!4d${number}`),
    new RegExp(String.raw`[?&](?:q|query|ll|destination|center)=${number}\s*,\s*${number}`),
    new RegExp(String.raw`@${number},${number}`),
    new RegExp(String.raw`^${number}\s*[,;\s]\s*${number}$`)
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (!match) continue;
    const latitude = Number(match[1]);
    const longitude = Number(match[2]);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 && (latitude !== 0 || longitude !== 0))
      return [latitude, longitude];
  }
  return null;
}

/** Link curto do Google Maps (do botão Compartilhar): precisa seguir o redirecionamento para achar o ponto. */
export const isShortMapLink = (text: string) =>
  /^https:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\/[\w-]+/i.test(String(text ?? '').trim());
