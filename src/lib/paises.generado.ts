// GENERADO por scripts/generar-monedas-ts.mjs desde handoff-v2/datos/pais-moneda.json
// No editar a mano: cambia el JSON y corre `npm run monedas`.

/**
 * País (ISO 3166) → moneda sugerida al empezar.
 *
 * Se propone con el PAÍS, no con el idioma: `es-MX` y `es-PE` comparten idioma
 * y no comparten moneda. Si el país no está, se devuelve null y se pregunta —
 * nunca se inventa una moneda.
 */
export const PAIS_MONEDA: Record<string, string> = {
  "PE": "PEN",
  "MX": "MXN",
  "BR": "BRL",
  "AR": "ARS",
  "CO": "COP",
  "CL": "CLP",
  "UY": "UYU",
  "BO": "BOB",
  "PY": "PYG",
  "CR": "CRC",
  "GT": "GTQ",
  "DO": "DOP",
  "VE": "VES",
  "HN": "HNL",
  "NI": "NIO",
  "PA": "PAB",
  "EC": "USD",
  "SV": "USD",
  "PR": "USD",
  "US": "USD",
  "GB": "GBP",
  "JP": "JPY",
  "CH": "CHF",
  "CA": "CAD",
  "AU": "AUD",
  "CN": "CNY",
  "NZ": "AUD",
  "ES": "EUR",
  "FR": "EUR",
  "DE": "EUR",
  "IT": "EUR",
  "PT": "EUR",
  "NL": "EUR",
  "BE": "EUR",
  "AT": "EUR",
  "IE": "EUR",
  "FI": "EUR",
  "GR": "EUR",
  "SK": "EUR",
  "SI": "EUR",
  "LT": "EUR",
  "LV": "EUR",
  "EE": "EUR",
  "LU": "EUR",
  "MT": "EUR",
  "CY": "EUR",
  "HR": "EUR"
};
