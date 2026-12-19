const rubFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const rubExactFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const moscowDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow' });
const gbFormat = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});
const mbFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

const MB = 1024 * 1024;
const GB = 1024 * MB;

export function formatRub(kopeks: number): string {
  const format = kopeks % 100 === 0 ? rubFormat : rubExactFormat;
  return `${format.format(kopeks / 100)}\u00A0₽`;
}

export function moscowToday(): string {
  return moscowDate.format(new Date());
}

export function formatBytes(bytes: number, units: { gb: string; mb: string }): string {
  if (bytes >= GB) return `${gbFormat.format(bytes / GB)} ${units.gb}`;
  return `${mbFormat.format(bytes / MB)} ${units.mb}`;
}

export function rubToKopeks(input: string): number | null {
  const normalized = input.replace(/\s/g, '').replace(',', '.');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export function kopeksToRubInput(kopeks: number): string {
  const rub = Math.floor(kopeks / 100);
  const rest = kopeks % 100;
  if (rest === 0) return String(rub);
  return `${rub},${String(rest).padStart(2, '0').replace(/0$/, '')}`;
}
