/** Météo du parcours (Open-Meteo, sans clé : modèles de Météo-France puis ECMWF). Golf du Fort, Illkirch-Graffenstaden. */
export interface Weather {
  temp: number;
  label: string;
  /** Ambiance de la carte : sun, part, cloud, rain, fog, snow, night. */
  kind: string;
  /** Risque de pluie en %, affiché à partir de 20 %. */
  rain: number | null;
  wind: number;
  when: string;
}

const BASE =
  'https://api.open-meteo.com/v1/forecast?latitude=48.523&longitude=7.738&wind_speed_unit=kmh&timezone=Europe%2FParis';
const DOWL = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

export function wxKind(code: number): [string, string] {
  if (code === 0 || code === 1) return ['Ensoleillé', 'sun'];
  if (code === 2) return ['Éclaircies', 'part'];
  if (code === 3) return ['Couvert', 'cloud'];
  if (code === 45 || code === 48) return ['Brouillard', 'fog'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['Neige', 'snow'];
  if (code >= 95) return ['Orage', 'rain'];
  return ['Pluie', 'rain'];
}

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Prévision à l'heure du départ (jusqu'à 16 jours), sinon la météo actuelle. null si hors ligne. */
export async function loadWeather(at: Date | null): Promise<Weather | null> {
  try {
    let t: number, code: number, wind: number, isDay: number, when: string;
    let rain: number | null = null;
    if (at) {
      const date = ymd(at);
      const hour = String(Math.min(23, Math.round(at.getHours() + at.getMinutes() / 60))).padStart(2, '0');
      const res = await fetch(
        `${BASE}&hourly=temperature_2m,weather_code,wind_speed_10m,precipitation_probability,is_day&start_date=${date}&end_date=${date}`,
      );
      const h = (await res.json()).hourly;
      const i = h.time.indexOf(`${date}T${hour}:00`);
      if (i < 0) return null;
      [t, code, wind, rain, isDay] = [
        h.temperature_2m[i],
        h.weather_code[i],
        h.wind_speed_10m[i],
        h.precipitation_probability[i],
        h.is_day[i],
      ];
      when = `Prévu ${DOWL[at.getDay()]} ${hour} h`;
    } else {
      const c = (await (await fetch(`${BASE}&current=temperature_2m,weather_code,wind_speed_10m,is_day`)).json())
        .current;
      [t, code, wind, isDay] = [c.temperature_2m, c.weather_code, c.wind_speed_10m, c.is_day];
      when = 'Maintenant';
    }
    let [label, kind] = wxKind(code);
    if (!isDay && (kind === 'sun' || kind === 'part')) [label, kind] = ['Dégagé', 'night'];
    return {
      temp: Math.round(t),
      label,
      kind,
      rain: rain != null && rain >= 20 ? rain : null,
      wind: Math.round(wind),
      when,
    };
  } catch {
    return null; // hors ligne : la carte reste sans météo
  }
}
