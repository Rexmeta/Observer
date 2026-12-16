import { Dashboard, names } from "./Dashboard";
import { Monitor } from "./signals";
import { ResultReport } from "./ResultReport";
import { Link2 } from "lucide-react";
import { meaning } from "./meaning";
import React, { useEffect, useRef, useState, useMemo } from "react";
import { createRoot } from "react-dom/client";
import {
  AudioLines,
  FileVideo,
  Video,
  Trash2,
  Languages,
  Settings,
  ChevronRight,
  X,
  ArrowLeft,
  NotebookPen,
  TextQuote,
  Clock3,
  Radio,
  Plus,
  FolderOpen,
  ScanFace,
} from "lucide-react";
import "@fontsource-variable/noto-sans-kr";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "./style.css";
import { tr as t, api, en, clock, spans } from "./shared";
import { Review, initial } from "./Review";
import { Timeline, Voice } from "./panels";
import { Tracking } from "./tracking";
const lang = () => {
  localStorage.lang = en ? "ko" : "en";
  location.reload();
};
function App() {
  const [data, put] = useState<any>({ list: [] }),
    [d, setD] = useState<any>(),
    [modal, open] = useState<any>(),
    [link, setLink] = useState(""),
    [rec, record] = useState(false),
    [error, warn] = useState(""),
    [live, stream] = useState<MediaStream>(),
    [busy, wait] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const reload = () => api("list").then(put);
  useEffect(() => {
    reload();
    window.onunhandledrejection = (e) => {
      warn(String(e.reason).slice(0, 200));
      wait(false);
    };
  }, []);
  const name = localStorage.product || data.name || "Observer";
  document.title = name;
  const logo = (
    <strong className="logo">
      <AudioLines />
      {name}
    </strong>
  );
  async function enter(x: any) {
    open(null);
    wait(true);
    warn("");
    if (x.url) {
      try {
        const sid = await api("import", {
          url: x.url,
          authorized: true,
          lang: en ? "en" : "ko",
        });
        setLink("");
        setD(await api(sid));
      } catch (err) {
        const msg = String(err);
        warn(
          msg.includes("youtube_unavailable")
            ? t(
                "YouTube 접근이 제한되었거나 지원되는 영상이 없습니다. 권한이 있는 영상 파일을 열어 주세요.",
                "YouTube unavailable. Open an authorized video file.",
              )
            : msg.includes("link_size")
              ? t("링크 영상은 1GB까지 지원합니다.", "Link limit is 1 GB.")
              : /invalid_link|youtube_link|private_address/.test(msg)
                ? t(
                    "공개 HTTP(S) 영상 주소 또는 YouTube 영상 한 개의 링크를 입력하세요.",
                    "Enter a public HTTP(S) video or a single YouTube URL.",
                  )
                : t(
                    "영상을 가져올 수 없습니다. 직접 재생되는 MP4·MOV·WebM 주소나 영상 파일을 사용하세요.",
                    "Could not import. Use a direct MP4, MOV or WebM link or open a file.",
                  ),
        );
      } finally {
        wait(false);
      }
      return;
    }
    let media;
    if (x === "live")
      media = await navigator.mediaDevices.getUserMedia({
        video: { width: 1280 },
        audio: true,
      });
    let sid;
    try {
      sid = await api("new", {
        title:
          x.name ||
          t("면담", "Interview") + " · " + new Date().toLocaleString(),
        lang: en ? "en" : "ko",
      });
    } catch (e) {
      media?.getTracks().forEach((track) => track.stop());
      throw e;
    }
    stream(media);
    setD(await api(sid));
    wait(false);
    if (x instanceof File) await upload(sid, x);
  }
  async function upload(sid: string, x: File) {
    const form = new FormData();
    form.append("file", x);
    wait(true);
    try {
      await api(sid + "/file", form);
      setD(await api(sid));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      {error && (
        <button className="toast" onClick={() => warn("")}>
          {error}
          <X />
        </button>
      )}
      {busy && (
        <div className="toast busy">
          {link
            ? t("영상 가져오는 중…", "Importing video…")
            : t("입력 준비 중…", "Preparing…")}
        </div>
      )}
      {d ? (
        <Studio
          key={d.id}
          {...{ d, setD, logo, live, rec, upload, stream, stt: data.stt }}
          back={() => {
            setD(null);
            reload();
          }}
        />
      ) : (
        <div
          className="home"
          inert={busy}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (!busy && e.dataTransfer.files[0]) open(e.dataTransfer.files[0]);
          }}
        >
          <header>
            {logo}
            <div className="grow" />
            <button onClick={lang}>
              <Languages />
              {en ? "한국어" : "EN"}
            </button>
            <button onClick={() => open("settings")}>
              <Settings />
            </button>
          </header>
          <main>
            <div className="choices">
              <button onClick={() => input.current?.click()}>
                <FolderOpen />
                <span>
                  {t("영상 열기", "Open video")}
                  <small>
                    {t("파일을 끌어 놓거나 클릭하세요", "Drop a file or click")}{" "}
                    · MP4 / MOV / WEBM
                  </small>
                </span>
                <ChevronRight />
              </button>
              <button onClick={() => open("live")}>
                <Video />
                <span>
                  {t("실시간 분석", "Live analysis")}
                  <small>
                    {t("카메라 및 마이크", "Camera and microphone")}
                  </small>
                </span>
                <ChevronRight />
              </button>
            </div>
            <form
              className="linkImport"
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy)
                  open({
                    url: link.trim(),
                    name: t("영상 링크 분석", "Analyze video link"),
                  });
              }}
            >
              <Link2 />
              <input
                type="url"
                required
                maxLength={8192}
                value={link}
                onChange={(e) => setLink(e.target.value)}
                placeholder={t(
                  "YouTube 또는 영상 링크 붙여넣기",
                  "Paste a YouTube or video link",
                )}
                aria-label={t("영상 링크", "Video link")}
              />
              <button className="primary" disabled={busy || !link.trim()}>
                {t("링크 분석", "Analyze link")}
              </button>
            </form>
            <input
              type="file"
              hidden
              accept=".mp4,.mov,.webm"
              ref={input}
              onChange={(e) => {
                open(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <h3>
              <Clock3 />
              {t("최근 세션", "Recent sessions")}{" "}
              <small>{data.list.length}</small>
            </h3>
            {!data.list.length && (
              <p className="empty">
                {t("저장된 세션이 없습니다", "No saved sessions")}
              </p>
            )}
            {data.list.map((s: any) => (
              <div className="recent" key={s.id}>
                <button onClick={async () => setD(await api(s.id))}>
                  <FileVideo />
                  {s.title}
                </button>
                <small>{clock(s.duration)}</small>
                <button
                  title="Delete"
                  onClick={async () => {
                    if (
                      confirm(
                        t(
                          "원본, 파생물, 승인본을 모두 삭제할까요?",
                          "Delete media and all reports?",
                        ),
                      )
                    ) {
                      await api(s.id, undefined, "DELETE");
                      reload();
                    }
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </main>
          {modal && (
            <div className="shade">
              <article className="dialog">
                <div className="row">
                  <h2>
                    {modal === "settings"
                      ? t("설정", "Settings")
                      : modal === "live"
                        ? t("실시간 분석", "Live analysis")
                        : modal.name}
                  </h2>
                  <button onClick={() => open(null)}>
                    <X />
                  </button>
                </div>
                {modal === "settings" ? (
                  <>
                    {data.package && (
                      <a href="/ui/package" download>
                        {t(
                          "소스 및 테스트 다운로드",
                          "Download source and tests",
                        )}{" "}
                        · ZIP
                      </a>
                    )}
                    <label>
                      {t("제품명", "Product name")}
                      <input
                        defaultValue={name}
                        onChange={(e) =>
                          (localStorage.product = e.target.value)
                        }
                      />
                    </label>
                    <button className="primary" onClick={() => open(null)}>
                      {t("적용", "Apply")}
                    </button>
                  </>
                ) : (
                  <>
                    <p>
                      {t(
                        "면담 검토를 위해 이 기기에서 얼굴·음성·전사를 분석합니다. 이 앱을 사용하는 평가자가 열람하며 외부 AI로 보내지 않습니다. 파일과 분석 기록(행동·음성 변화 시각 및 수치 포함)은 세션 삭제 시까지 보관합니다.",
                        "Local face, audio and transcript analysis for interview review. Local reviewers can access records including movement and audio change times and measurements until deletion. No external AI.",
                      )}
                    </p>
                    {modal.url && (
                      <p>
                        {t(
                          "링크 제공처에 접속해 영상 한 편을 다운로드합니다. 저장과 분석이 허용된 공개 영상만 사용하세요. 최대 1GB.",
                          "Downloads one public video from the provider. Only use videos you may store and analyze. Maximum 1 GB.",
                        )}
                      </p>
                    )}
                    {modal === "live" && (
                      <label>
                        <input
                          type="checkbox"
                          checked={rec}
                          onChange={(e) => record(e.target.checked)}
                        />
                        {t(
                          "녹화 저장 (끄면 전사와 관찰 수치만 남고 영상·음성은 폐기)",
                          "Save recording (otherwise only transcript and observations remain)",
                        )}
                      </label>
                    )}
                    <div className="row">
                      <button onClick={() => enter("manual")}>
                        {t("전사·수동 평가만", "Manual only")}
                      </button>
                      <button className="primary" onClick={() => enter(modal)}>
                        {t("처리 권한 확인 및 시작", "Authorize and start")}
                      </button>
                    </div>
                  </>
                )}
              </article>
            </div>
          )}
        </div>
      )}
    </>
  );
}
function Studio({ d, setD, live, stream, rec, upload, logo, back, stt }: any) {
  const video = useRef<HTMLVideoElement>(null),
    [rows, sound] = useState<any[]>([]),
    [at, A] = useState(0),
    [tab, T] = useState(""),
    [caption, C] = useState(true),
    [mirror, M] = useState(!!live),
    [body, B] = useState(true),
    [hands, H] = useState(false),
    [visible, V] = useState(true),
    [playing, P] = useState(false),
    [threshold, Q] = useState(d.threshold ?? -40),
    [review, setReview] = useState(initial(d)),
    [job, J] = useState<any>(),
    [mobile, toggle] = useState(false),
    flags = useRef(new Set<string>()),
    stopper = useRef<() => void>(() => {});
  const [audioEnd, setAudioEnd] = useState(0);
  const [notice, notify] = useState<any>(null);
  const [monitor] = useState(() => new Monitor(d.signals || []));
  const observationBuffer = useRef(new Map<number, any>());
  const chainRef = useRef(Promise.resolve());
  function flushObservations() {
    const samples = Array.from(observationBuffer.current.values());
    observationBuffer.current.clear();
    const signals = monitor.pending.splice(0, 300);
    chainRef.current = chainRef.current
      .catch(() => {})
      .then(async () => {
        for (
          let i = 0;
          i < Math.max(samples.length, signals.length);
          i += 500
        ) {
          try {
            await api(d.id + "/observations", {
              consent: true,
              signals: i === 0 ? signals : [],
              samples: samples.slice(i, i + 500),
            });
          } catch (e) {
            if (i === 0) monitor.pending.unshift(...signals);
            for (const row of samples.slice(i)) {
              const key = Math.floor(row.time / 200);
              if (!observationBuffer.current.has(key))
                observationBuffer.current.set(key, row);
            }
            throw e;
          }
        }
      });
    return chainRef.current;
  }
  useEffect(() => {
    const id = setInterval(
      () => flushObservations().catch(() => flag("observations pending")),
      2000,
    );
    return () => {
      clearInterval(id);
      flushObservations();
    };
  }, []);
  const flag = (x: string) => flags.current.add(x);
  const refresh = async () => {
    const v = await api(d.id);
    setD(v);
    setReview(initial(v));
  };
  useEffect(() => {
    if (!d.job) return;
    let alive = true;
    async function poll() {
      const j = await api("job/" + d.job);
      if (!alive) return;
      J(j);
      if (j.status !== "running" || j.progress > 24) {
        const [s, r] = await Promise.all([api(d.id), api(d.id + "/samples")]);
        if (alive) {
          setD(s);
          sound(r);
        }
      }
      if (j.status === "running" && alive) setTimeout(poll, 1000);
    }
    poll();
    return () => {
      alive = false;
    };
  }, [d.job]);
  useEffect(() => {
    const v = video.current!;
    if (live) {
      v.srcObject = live;
      v.muted = true;
      v.play();
      const ctx = new AudioContext({ sampleRate: 16000 }),
        chunks: Blob[] = [];
      const recorder = rec ? new MediaRecorder(live) : null;
      let active = true,
        count = 0,
        batch: Int16Array[] = [],
        chain = Promise.resolve(),
        audio = Promise.resolve();
      if (recorder) {
        recorder.ondataavailable = (e) => chunks.push(e.data);
        recorder.start(1000);
      }
      function transcribe() {
        if (!stt || !batch.length) return;
        const offset = count - batch.length * 200,
          blob = new Blob(batch as BlobPart[], {
            type: "application/octet-stream",
          });
        batch = [];
        chain = chain
          .then(async () => {
            const words = await api(
              "stt?offset=" + offset + "&lang=" + (en ? "en" : "ko"),
              blob,
            );
            if (words.length) {
              const result = await api(d.id + "/words", { words });
              if (active) setD(result);
            }
          })
          .catch(() => {
            flag("STT unavailable");
          });
      }
      ctx.audioWorklet.addModule("/audio.js").then(() => {
        if (!active) return;
        const work = new AudioWorkletNode(ctx, "pcm");
        ctx.createMediaStreamSource(live).connect(work);
        work.connect(ctx.destination);
        work.port.onmessage = ({ data }) => {
          if (!active) return;
          count += 200;
          A(count);
          if (stt) {
            batch.push(data);
            if (batch.length === 30) transcribe();
          }
          const capturedAt = count;
          audio = audio
            .catch(() => {
              flag("audio gap");
              sound([]);
            })
            .then(async () => {
              const r = await api(
                "audio",
                new Blob([data], { type: "application/octet-stream" }),
              );
              if (active) {
                if (r.some((x: any) => x[3])) flag("clipping");
                setAudioEnd(capturedAt);
                sound((old) => [...old, ...r].slice(-3000));
              }
            });
        };
      });
      const release = () => {
        active = false;
        live.getTracks().forEach((x: any) => x.stop());
        if (ctx.state !== "closed") ctx.close();
      };
      stopper.current = async () => {
        const done = recorder
          ? new Promise<void>((resolve) => {
              recorder.onstop = () => resolve();
              recorder.stop();
            })
          : Promise.resolve();
        release();
        await done;
        await flushObservations();
        await chain;
        v.srcObject = null;
        v.muted = false;
        stream(undefined);
        A(0);
        sound([]);
        M(false);
        if (recorder) await upload(d.id, new File(chunks, "capture.webm"));
        else {
          await api(d.id + "/end", {
            duration: count,
            flags: [...flags.current],
          });
          if (batch.length && stt) {
            const words = await api(
              "stt?offset=" +
                (count - batch.length * 200) +
                "&lang=" +
                (en ? "en" : "ko"),
              new Blob(batch as BlobPart[], {
                type: "application/octet-stream",
              }),
            );
            if (words.length) await api(d.id + "/words", { words });
          }
          await refresh();
        }
      };
      window.addEventListener("pagehide", release);
      return () => {
        release();
        window.removeEventListener("pagehide", release);
      };
    }
    let rid = 0,
      last = 0;
    function tick(_: number, m: VideoFrameCallbackMetadata) {
      A(Math.round(m.mediaTime * 1000));
      if (m.presentedFrames > last + 1 && last) flag("dropped frames");
      last = m.presentedFrames;
      rid = v.requestVideoFrameCallback(tick);
    }
    rid = v.requestVideoFrameCallback(tick);
    return () => v.cancelVideoFrameCallback(rid);
  }, [live]);
  const words = useMemo(
    () => d.words.filter((w: any) => !w.withdrawn),
    [d.words],
  );
  const current = words.find((w: any) => w.startMs <= at && at < w.endMs);
  const length = d.duration || words.at(-1)?.endMs || 0,
    offset = live ? Math.max(0, at - 60000) : 0,
    index = live ? rows.length - 1 : Math.floor(at / 20);
  const [cuts, save] = useState<any[]>(d.cuts || []),
    [open, view] = useState("");
  const [lane, setLane] = useState("default");
  const [picked, pick] = useState<{ event: any } | null>(null);
  const events = useMemo(
    () =>
      [...(d.dialogue || []), ...monitor.log].sort((a, b) => a.time - b.time),
    [monitor.log, d.dialogue],
  );
  // Resolve the selection against current revisions. Never retain removed quotes.
  const focus = picked && events.includes(picked.event) ? picked : null;
  const marks = useMemo(
    () =>
      (lane === "default"
        ? [
            ...cuts.map((c) => ({
              atMs: c.time,
              note: "P" + c.person + " · " + c.kind,
              show: () => {
                video.current?.pause();
                view(c.id);
              },
            })),
            ...d.marks,
            ...words.map((w: any) => ({ atMs: w.startMs, note: w.text })),
            ...spans(rows, (r) => r[2], 200).map(([a]) => ({
              atMs: a + offset,
              note: "VAD",
            })),
          ]
        : events
            .filter((e) =>
              lane === "dialogue"
                ? e.right
                : !e.right && (lane === "motion" ? e.track : !e.track),
            )
            .map((e) => ({
              atMs: e.time,
              note: clock(e.time) + " · " + names[e.kind],
              event: e,
              show: () => {
                video.current?.pause();
                seek(e.time);
                pick({ event: e });
              },
            }))
      )
        .sort((a, b) => a.atMs - b.atMs)
        .map((m, i) => ({ ...m, n: String(i + 1).padStart(2, "0") })),
    [words, d.marks, rows, cuts, lane, events, length, d.ready, live, offset],
  );
  const seek = (a: number, play = false) => {
    if (live || d.liveEnded) return;
    a = Math.max(0, Math.min(a, length));
    A(Math.round(a));
    if (d.ready) {
      video.current!.currentTime = a / 1000;
      if (play) video.current!.play();
    }
  };
  const full = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
  const bookmark = async () => {
    if (!live && !d.liveEnded) {
      const note = prompt(t("북마크 메모", "Bookmark note"));
      if (note != null) setD(await api(d.id + "/mark", { atMs: at, note }));
    }
  };
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        document.querySelector(".cutView") ||
        tab ||
        live ||
        /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) ||
        e.ctrlKey ||
        e.metaKey
      )
        return;
      const v = video.current!;
      switch (e.key.toLowerCase()) {
        case " ":
          e.preventDefault();
          if (d.ready) v.paused ? v.play() : v.pause();
          break;
        case "arrowleft":
          seek(at - 5000);
          break;
        case "arrowright":
          seek(at + 5000);
          break;
        case "m":
          bookmark();
          break;
        case "f":
          full();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const analyzing = job?.status === "running" || live;
  const fps = d.fps?.split("/").map(Number);
  const speech = rows[index]?.[2];
  const validWords = words.filter(
    (w: any) => w.speakerId && w.endMs > w.startMs,
  );
  const delays = validWords
    .slice(1)
    .map((w: any, i: number) =>
      w.speakerId !== validWords[i].speakerId
        ? w.startMs - validWords[i].endMs
        : null,
    )
    .filter((x: any) => x != null);
  if (delays.some((x: number) => x < 0)) flag("overlap");
  return (
    <div className={"studio" + (mobile ? " expanded" : "")}>
      <header>
        <button
          onClick={() => {
            if (live) stopper.current();
            else back();
          }}
        >
          <ArrowLeft />
          {logo}
        </button>
        <div className="title">
          {d.title}
          <small>{current?.context}</small>
        </div>
        <div className="grow" />
        <div className="status">
          <small>REVIEW STATUS</small>
          <b>
            {analyzing
              ? t("분석 중", "Analyzing")
              : d.approved
                ? t("검토 완료", "Approved")
                : t("검토 대기", "Pending")}
          </b>
        </div>
        {!live &&
          (d.ready ||
            d.liveEnded ||
            d.lastResult ||
            Object.keys(d.observations || {}).length > 0) && (
            <button
              className="resultButton"
              disabled={!!analyzing || (!!d.job && job?.status !== "done")}
              onClick={async () => {
                video.current?.pause();
                await flushObservations();
                T("result");
              }}
            >
              {t("결과 리포트", "Report")}
            </button>
          )}
        <button onClick={() => T("text")}>
          <TextQuote />
          {t("전사", "Text")}
        </button>
        <button
          className="primary"
          onClick={async () => {
            if (!live) video.current?.pause();
            await flushObservations();
            T("review");
          }}
        >
          <NotebookPen />
          {t("검토", "Review")}
        </button>
      </header>
      <div className="workspace">
        <div className="screen">
          <video
            ref={video}
            playsInline
            preload="auto"
            style={{ transform: mirror ? "scaleX(-1)" : "" }}
            src={d.ready ? "/ui/" + d.id + "/play" : undefined}
            onPlay={() => P(true)}
            onPause={() => P(false)}
            onEnded={() => A(length)}
          />
          {(live || d.ready || d.liveEnded) && (
            <Dashboard
              {...{
                d,
                at,
                monitor,
                rows,
                index,
                body,
                visible,
                live,
                audioEnd,
              }}
              focus={focus?.event}
              clearFocus={() => pick(null)}
              seek={(ms: number, play = false) => {
                if (!play) video.current?.pause();
                seek(ms, play);
              }}
            />
          )}
          <div className="badge">
            <AudioLines />
            {live && "LIVE · "}
            {!rows[index]
              ? t("신호 없음", "No signal")
              : speech
                ? current?.speakerId
                  ? current.speakerId + t(" 발화 중", " speaking")
                  : t("음성 감지", "Voice detected")
                : t("비발화", "No speech")}
          </div>
          {caption && current && (
            <div className="caption">
              <strong>{current.text}</strong>
            </div>
          )}
          {!live && !d.ready && (
            <div className="placeholder">
              <ScanFace />
              {analyzing
                ? t("영상 준비 중", "Preparing video")
                : t(
                    "영상 없음 · 전사 및 수동 검토",
                    "Transcript and manual review",
                  )}
            </div>
          )}
          {job && job.status !== "done" && (
            <button
              className="progress"
              onClick={async () => {
                if (analyzing) await api(d.id + "/stop", {});
                else {
                  await api(d.id + "/start", {});
                  await refresh();
                }
              }}
            >
              {analyzing
                ? job.progress + "% · " + t("취소", "Cancel")
                : (job.error || job.status) + " · " + t("재개", "Resume")}
            </button>
          )}
        </div>
        <button className="mobile" onClick={() => toggle(!mobile)}>
          {t("상세 분석", "Details")} {mobile ? "−" : "+"}
        </button>
        {visible && notice && at >= notice.time && at - notice.time < 2400 ? (
          <button
            className="quote cue"
            onClick={() => {
              if (!live && notice.id) {
                video.current?.pause();
                view(notice.id);
              } else notify(null);
            }}
          >
            <label>
              OBSERVATION · P{notice.track}
              <small>{clock(notice.time)}</small>
            </label>
            <b>{notice.label}</b>
            <label>POSSIBLE MEANING</label>
            <small>{meaning(notice.kind, notice.delta, notice.context)}</small>
          </button>
        ) : (
          <button
            className="quote"
            onClick={() => (current ? seek(current.startMs) : T("text"))}
          >
            <label>
              {current
                ? words[0] === current
                  ? t("첫 발화", "First utterance")
                  : current.text.endsWith("?")
                    ? t("확인 질문", "Question")
                    : t("답변 중", "Response")
                : t("현재 구간", "Current segment")}
              <small>{clock(current?.startMs ?? at)}</small>
            </label>
            <strong>
              {current
                ? "“" + current.text + "”"
                : t("현재 자막이 없습니다", "No active caption")}
            </strong>
            <small>
              {current
                ? current.speakerId || t("화자 미확인", "Unknown speaker")
                : t("전체 전사 열기 ↗", "Open transcript ↗")}
            </small>
          </button>
        )}
        <Voice {...{ rows, index, words, at }} />
        <Tracking
          {...{ video, at, mirror, body, hands, live, visible }}
          notify={notify}
          monitor={monitor}
          audioEnd={audioEnd}
          observationBuffer={observationBuffer}
          session={d}
          rows={rows}
          {...{ cuts, save, open, view }}
          onFlag={flag}
        />
      </div>
      <Timeline
        lane={lane}
        onLane={(next: string) => {
          setLane(next);
          pick(null);
        }}
        selected={focus?.event}
        {...{
          at,
          length,
          video,
          rows,
          offset,
          seek,
          live,
          marks,
          threshold,
          caption,
          bookmark,
          full,
          playing,
        }}
        fps={(fps && fps[0] / fps[1]) || 30}
        canPlay={!!d.ready}
        stop={() => stopper.current()}
        setCaption={C}
        settings={() => T("settings")}
      />
      {tab === "result" ? (
        <ResultReport
          d={d}
          close={() => T("")}
          save={(lastResult: any) =>
            setD((old: any) => ({ ...old, lastResult }))
          }
          seek={(ms: number) => {
            T("");
            seek(ms);
          }}
        />
      ) : tab === "settings" ? (
        <div className="shade">
          <article className="drawer">
            <div className="row">
              <h2>{t("분석 설정", "Settings")}</h2>
              <button onClick={() => T("")}>
                <X />
              </button>
            </div>
            {[
              [t("얼굴 추적", "Face"), visible, V],
              [t("좌우 반전", "Mirror"), mirror, M],
              [t("상체", "Pose"), body, B],
              [t("손", "Hands"), hands, H],
            ].map(([label, value, fn]: any) => (
              <label key={label}>
                <input
                  type="checkbox"
                  checked={value}
                  onChange={(e) => fn(e.target.checked)}
                />
                {label}
              </label>
            ))}
            <p>
              {t(
                "입 이동량 · 코끝 기준 입술 중심의 눈 연결선 수직 방향 변화량을 눈 사이 거리로 나눈 절댓값입니다.",
                "Mouth Δ · absolute change of lip midpoint relative to nose, perpendicular to eye line, divided by interocular distance.",
              )}{" "}
              (% IOD)
            </p>
            <label>
              {t("정숙 기준", "Quiet")} {threshold} dBFS
              <input
                type="range"
                min="-70"
                max="-15"
                value={threshold}
                onChange={(e) => Q(+e.target.value)}
              />
            </label>
            <p>
              VAD · {t("발화", "Speech")}{" "}
              {(rows.filter((r) => r[2]).length * 0.02).toFixed(2)}s /{" "}
              {t("비발화", "Non-speech")}{" "}
              {(rows.filter((r) => !r[2]).length * 0.02).toFixed(2)}s
            </p>
            <p>
              {t("정숙", "Quiet")} ≥250ms ·{" "}
              {spans(rows, (r) => r[0] < threshold).reduce(
                (n, [a, b]) => n + b - a,
                0,
              )}
              ms
            </p>
            <p>
              {t("응답 간격", "Response gap")} · {delays.join(", ") || "—"} ms
            </p>
            {validWords.map((w: any) => (
              <p key={w.id}>
                {clock(w.startMs)} ·{" "}
                {Math.round(
                  (w.text.trim().split(/\s+/).length * 60000) /
                    (w.endMs - w.startMs),
                )}{" "}
                {t("어절/분", "words/min")}
              </p>
            ))}
            <p>{[...d.flags, ...flags.current].join(" · ")}</p>
            {!stt && <p>STT OFF · ./models.sh</p>}
            {!live &&
              !d.liveEnded &&
              marks.map((m) => (
                <div className="row" key={m.n}>
                  <small>
                    {m.n} {clock(m.atMs)} {m.note}
                  </small>
                  {d.ready && (
                    <a download href={"/ui/" + d.id + "/clip?at=" + m.atMs}>
                      MP4
                    </a>
                  )}
                  <button
                    onClick={() => {
                      T("");
                      seek(m.atMs - 5000, true);
                    }}
                  >
                    {t("맥락 재생", "Context")}
                  </button>
                </div>
              ))}
          </article>
        </div>
      ) : (
        tab && (
          <Review
            {...{ tab, d, setD, at, seek, review, setReview, threshold, rows }}
            analyzing={!!analyzing}
            flushObservations={flushObservations}
            flags={[...flags.current]}
            close={() => T("")}
          />
        )
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
