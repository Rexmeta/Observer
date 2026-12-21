import React from "react";
import { tr as t } from "./shared";
import type { Detail } from "./observation";

export const faceNames: Record<string, string> = {
  gazeYaw: t("3D 시선 좌우", "Gaze yaw"),
  gazePitch: t("3D 시선 상하", "Gaze pitch"),
  lipOpen: t("입술 간격 · 보정 눈 간격 대비", "Lip gap / adjusted eye span"),
  irisX: t("홍채 수평 이동", "Horizontal iris shift"),
  irisY: t("홍채 수직 이동", "Vertical iris shift"),
  yaw: t("머리 좌우 회전", "Head yaw"),
  headPitch: t("머리 상하 회전", "Head pitch"),
  eyeGap: t("눈 열림 좌우차", "Eye opening L−R"),
  browGap: t("눈썹 높이 좌우차", "Brow L−R"),
  lipGap: t("입꼬리 높이 좌우차", "Corner L−R"),
};
const parts = [
  ["eye", t("눈 열림", "Eye opening"), "EAR ×100"],
  ["brow", t("눈썹 높이", "Brow height"), "% IOD"],
  ["corner", t("입꼬리", "Lip corner"), "% IOD"],
];
const axes = [
  ["yaw", "Yaw"],
  ["pitch", "Pitch"],
  ["roll", "Roll"],
];
const labels = t("원본 좌 / 우", "Source L / R");
export function FaceReadout({
  detail: d,
  limited,
  track,
}: {
  detail: Detail;
  limited: boolean;
  track: number;
}) {
  const value = (key: string) => d[key as keyof Detail] ?? "—";
  return (
    <div className="faceReadout">
      <div>
        <span>
          P{track} ·{" "}
          {limited ? t("제한 측정", "Limited") : t("머리 방향", "Head pose")}
        </span>
        <b>{axes.map(([key]) => value(key)).join(" / ")}°</b>
      </div>
      <small>Yaw / Pitch / Roll　·　{labels}</small>
      {parts.map(([key, name, unit]) => (
        <div key={key}>
          <span>
            {name} <small>{unit}</small>
          </span>
          <b>
            {value(key + "L")} / {value(key + "R")}
          </b>
        </div>
      ))}
      {d.gazeYaw != null && (
        <div>
          <span>{t("3D 시선 좌우 / 상하", "Gaze yaw / pitch")}</span>
          <b>
            {d.gazeYaw}° / {d.gazePitch}°
          </b>
        </div>
      )}
      {d.lipOpen != null && (
        <div>
          <span>{t("입술 간격 · 제한", "Lip gap · limited")}</span>
          <b>{d.lipOpen}%</b>
        </div>
      )}
      {d.handOverlap && (
        <small>
          {t(
            "손과 얼굴 겹침 · 일부 측정 보류",
            "Hand overlap · affected areas withheld",
          )}
        </small>
      )}
    </div>
  );
}

export function FaceSummary({ groups }: any) {
  if (!groups?.length) return null;
  return (
    <section className="faceSummary">
      <h3>{t("얼굴 부위별 측정", "Facial measurements")}</h3>
      <p>
        {t(
          "원본 영상의 좌·우 순서입니다. 눈 열림은 눈 폭 대비 눈꺼풀 간격, 입꼬리는 입술 중앙 대비 높이입니다. 좌우차는 왼쪽 값에서 오른쪽 값을 뺀 수치입니다.",
          "Source left and right. Eye opening is relative to eye width. Lip corners are relative to the lip center. Differences use left minus right.",
        )}
      </p>
      {groups.map((g: any) => (
        <div key={g.track}>
          {["full", "limited"].map((bucket) => {
            const data = g[bucket];
            if (!Object.keys(data).length) return null;
            const cell = (k: string) => {
              const v = data[k];
              return v ? (
                <>
                  {v.median}
                  <small>
                    {v.low} – {v.high} · n={v.count}
                  </small>
                </>
              ) : (
                "—"
              );
            };
            return (
              <table key={bucket}>
                <caption>
                  P{g.track} ·{" "}
                  {bucket === "full"
                    ? t("일반 측정", "Standard")
                    : t(
                        "제한 측정 · 변화 판정 제외",
                        "Limited · excluded from events",
                      )}
                </caption>
                <thead>
                  <tr>
                    <th>{t("중앙값 · 범위 · 표본", "Median · range · n")}</th>
                    <th>{t("원본 왼쪽", "Source left")}</th>
                    <th>{t("원본 오른쪽", "Source right")}</th>
                  </tr>
                </thead>
                <tbody>
                  {parts
                    .filter(([k]) => data[k + "L"] || data[k + "R"])
                    .map(([key, name, unit]) => (
                      <tr key={key}>
                        <th>
                          {name} <small>{unit}</small>
                        </th>
                        <td>{cell(key + "L")}</td>
                        <td>{cell(key + "R")}</td>
                      </tr>
                    ))}
                  {["irisX", "irisY", "gazeYaw", "gazePitch", "lipOpen"].map(
                    (key) =>
                      data[key] && (
                        <tr key={key}>
                          <th>
                            {faceNames[key]}
                            <small>
                              {key.startsWith("gaze")
                                ? " °"
                                : key === "lipOpen"
                                  ? " %"
                                  : t("눈 폭 대비 %", "% eye width")}
                            </small>
                          </th>
                          <td colSpan={2}>{cell(key)}</td>
                        </tr>
                      ),
                  )}
                  {axes
                    .filter(([k]) => data[k])
                    .map(([key, name]) => (
                      <tr key={key}>
                        <th>{name} °</th>
                        <td colSpan={2}>{cell(key)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            );
          })}
          {g.handOverlap > 0 && (
            <p>
              P{g.track} ·{" "}
              {t("손과 얼굴이 화면에서 겹친 표본", "Hand overlap samples")}{" "}
              {g.handOverlap}
            </p>
          )}
        </div>
      ))}
      <small>
        {t(
          "머리 각도는 모델 추정치입니다. 측면이나 작은 얼굴의 수치는 오차가 클 수 있습니다. — 표시는 측정 보류이며 0이 아닙니다.",
          "Head angles are estimates. Small and profile faces are less reliable. A dash means unavailable.",
        )}
      </small>
    </section>
  );
}
