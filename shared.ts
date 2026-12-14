export const en = localStorage.lang === "en";
export const tr = (a: string, b: string) => (en ? b : a);
export function clock(ms: number) {
  const n = Math.floor((ms || 0) / 10),
    pad = (v: number) => String(Math.floor(v)).padStart(2, "0");
  return (
    (n >= 360000 ? pad(n / 360000) + ":" : "") +
    pad((n / 6000) % 60) +
    ":" +
    pad((n / 100) % 60) +
    "." +
    pad(n % 100)
  );
}
export async function api(path: string, data?: any, method?: string) {
  const raw = data instanceof FormData || data instanceof Blob;
  const r = await fetch("/ui/" + path, {
    method: method || (data ? "POST" : "GET"),
    headers: raw ? {} : { "Content-Type": "application/json" },
    body: raw ? data : JSON.stringify(data),
  });
  if (!r.ok) throw Error(r.status + " " + (await r.text()));
  return r.json();
}
export const id = () => crypto.randomUUID();
export function download(data: any, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function spans(rows: any[], test: (r: any) => boolean, min = 250) {
  let out: number[][] = [],
    start = -1;
  for (let i = 0; i <= rows.length; i++) {
    if (rows[i] && test(rows[i])) {
      if (start < 0) start = i * 20;
    } else if (start >= 0) {
      if (i * 20 - start >= min) out.push([start, i * 20]);
      start = -1;
    }
  }
  return out;
}
