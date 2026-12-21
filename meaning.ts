import { tr as t } from "./shared";
export function meaning(kind: string, delta: number, context: boolean) {
  if (!Number.isFinite(delta))
    return t(
      "연속 측정값이 부족해 해석을 보류합니다.",
      "Too few reliable samples to interpret.",
    );
  if (kind === "hand")
    return t(
      "손동작이 설명을 보완했을 수 있습니다. 손이 보인 것만으로 동작의 의미를 알 수 없으니 발화와 함께 확인하세요.",
      "Gestures may illustrate an idea. Check the movement against the words.",
    );
  if (kind === "repeat")
    return t(
      "표현을 강조하거나 문장을 다시 시작한 것일 수 있습니다. 전사 중복인지 원음과 비교하세요.",
      "Repetition can mark emphasis or a restart. Check the recording for transcription duplicates.",
    );
  if (kind === "pitch")
    return t(
      "강조나 문장 끝의 억양일 수 있습니다. 혼합 음성에서는 화자 전환도 확인하세요.",
      "Check for emphasis, sentence intonation or a speaker change in mixed audio.",
    );
  if (Math.abs(delta) < ({ tilt: 7, mouth: 10, brow: 5 } as any)[kind])
    return t(
      "비교 구간에서 뚜렷한 변화가 확인되지 않았습니다. 한 프레임만으로 의미를 정하기 어렵습니다.",
      "No marked change in this interval. A single frame does not establish meaning.",
    );
  if (kind === "tilt")
    return t(
      "화면이나 상대를 향해 자세를 바꾼 것일 수 있습니다. 전체 화면에서 카메라 이동 여부도 확인하세요.",
      "The person may have shifted position. Check the wider view for camera movement.",
    );
  if (!context)
    return t(
      "같은 시각의 발화 기록이 없어 움직임과 말의 관계를 확인하기 어렵습니다.",
      "No matching speech context. Review the recording before interpreting the motion.",
    );
  if (kind === "brow")
    return delta > 0
      ? t(
          "발화의 한 부분을 강조하는 움직임일 수 있습니다. 화자가 맞는지, 어떤 단어와 겹쳤는지 확인하세요.",
          "The movement may accompany emphasis. Verify the speaker and timing.",
        )
      : t(
          "눈썹이 이전 위치로 돌아가는 과정일 수 있습니다. 직전 구간과 비교하세요.",
          "This could be a return to an earlier position. Check the preceding frames.",
        );
  return t(
    "발음에 따라 입술 간격이 달라질 수 있습니다. 같은 시각의 소리와 입 모양을 함께 확인하세요.",
    "Articulation can change lip opening. Compare the movement with the sound.",
  );
}

// Half-open spans are split at every transcript boundary, including overlaps.
export function speechAt(session: any, time: number) {
  const spans = session.speechTimeline || [];
  let lo = 0,
    hi = spans.length;
  while (lo < hi) {
    const i = (lo + hi) >>> 1;
    if (spans[i].endMs <= time) lo = i + 1;
    else hi = i;
  }
  return spans[lo]?.startMs <= time ? spans[lo] : undefined;
}
const names: Record<string, string> = {
  reported: t("인용 가능성", "Possible quotation"),
  conditional: t("가정", "Conditional"),
  clarify: t("재확인 표현", "Clarification cue"),
  correct: t("정정·재진술", "Rephrasing"),
  question: t("질문형", "Question form"),
  contrast: t("대조", "Contrast"),
  focus: t("강조 표현", "Emphasis cue"),
  example: t("예시·나열", "Example or list"),
  reason: t("근거·결과", "Reason or result"),
  negated: t("부정 표현", "Negation"),
};
export function cueLabel(s: any) {
  if (s?.overlap) return t("전사 구간 중첩", "Overlapping transcripts");
  if (!s?.cues) return "";
  const key = [
    "reported",
    "conditional",
    "negated",
    "clarify",
    "correct",
    "question",
    "contrast",
    "focus",
    "example",
    "reason",
  ].find((k) => s.cues[k]);
  return [
    s.afterQuestion
      ? t("다른 화자의 질문 직후", "After another speaker’s question")
      : "",
    key ? names[key] + " · “" + s.cues[key] + "”" : "",
  ]
    .filter(Boolean)
    .join(" / ");
}
export function reading(kind: string, s: any) {
  if (s?.overlap)
    return t(
      "여러 발화가 겹쳐 특정 발화와의 연결을 보류합니다.",
      "Overlapping transcripts prevent attribution.",
    );
  if (kind === "irisX" || kind === "irisY")
    return t(
      "두 눈의 홍채 상대 위치가 달라졌습니다. 머리 회전과 눈꺼풀 움직임을 함께 확인하세요. 응시 대상은 알 수 없습니다.",
      "Relative iris position changed. Check head and eyelid motion. The gaze target is unknown.",
    );
  if (kind === "eyeGap")
    return t(
      "좌우 눈 열림 차이가 달라졌습니다. 눈꺼풀 움직임과 안경 반사·가림을 대조하세요.",
      "Check eyelid motion, reflections and occlusion.",
    );
  if (kind === "lipGap" || kind === "browGap")
    return t(
      "좌우 높이 차이가 달라졌습니다. 발음과 고개 회전의 영향도 확인하세요.",
      "Compare the difference with articulation and head rotation.",
    );
  if (kind === "yaw" || kind === "headPitch")
    return s?.afterQuestion
      ? t(
          "질문 직후 머리 방향이 바뀌었습니다. 실제 대화 상대의 위치를 확인하세요.",
          "Head orientation changed after a question. Check the positions of the speakers.",
        )
      : t(
          "머리 방향이 바뀌었습니다. 화면 구도도 확인하세요. 시선이나 집중도를 뜻하지 않습니다.",
          "Check framing. Head orientation does not establish gaze or attention.",
        );
  if (!s?.cues) return "";
  const c = s.cues;
  if (c.reported || c.conditional || c.negated)
    return t(
      "인용·가정·부정의 범위를 확인하세요. 이 구절을 본인의 상태로 해석하기 어렵습니다.",
      "Check attribution, conditions and negation before treating this as self-report.",
    );
  if (kind === "pause")
    return t(
      "전사 경계와 실제 쉼이 일치하는지 원음을 확인하세요.",
      "Check the transcript boundary against the recorded pause.",
    );
  if (kind === "mouth")
    return t(
      "해당 구절의 발음과 겹친 움직임일 수 있습니다. 모음과 호흡을 확인하세요.",
      "Check articulation and breathing during this phrase.",
    );
  if (kind === "hand")
    return c.example || c.contrast
      ? t(
          "손으로 항목을 구분했을 수 있습니다. 손이 보인 시점과 실제 동작을 대조하세요.",
          "Check whether a gesture actually separated the items.",
        )
      : t(
          "손이 보인 시점과 설명 대상을 대조하세요. 검출만으로 의미를 알 수 없습니다.",
          "Check what was described when the hand appeared. Visibility alone is inconclusive.",
        );
  if (kind === "shoulder" || kind === "tilt")
    return s.afterQuestion
      ? t(
          "질문 뒤 발언 순서가 바뀌며 자세도 바뀌었을 수 있습니다. 구도 변화를 확인하세요.",
          "Check posture and camera motion at the turn change.",
        )
      : "";
  if (kind === "repeat" || c.correct)
    return t(
      "말을 고쳐 시작한 부분일 수 있습니다. 바뀐 단어와 전사 중복을 확인하세요.",
      "Check for a restart, changed wording or duplicate transcription.",
    );
  if (c.clarify || c.question)
    return kind === "brow" || kind === "brief"
      ? t(
          "질문을 표시하는 동작일 수 있습니다. 화자와 청자 중 누구의 눈썹이 움직였는지 확인하세요.",
          "This may accompany a question. Check whose brows moved.",
        )
      : t(
          "질문 끝의 억양일 수 있습니다. 화자 교대와 문장 끝을 대조하세요.",
          "Check question intonation against a speaker change.",
        );
  if (c.focus || c.contrast || c.example || c.reason)
    return t(
      "설명의 초점을 옮기는 대목일 수 있습니다. 표시된 표현과 소리·동작의 순서를 확인하세요.",
      "This may mark a shift of focus. Compare the cue with the timing of speech and movement.",
    );
  if (s.afterQuestion)
    return t(
      "답변을 시작하며 나타난 변화일 수 있습니다. 직전 질문과 화자 전환을 확인하세요.",
      "Check for a turn change at the start of a response.",
    );
  return "";
}
export function contextual(kind: string, delta: number, s: any) {
  if (
    kind.endsWith("Gap") &&
    Number.isFinite(delta) &&
    Math.abs(delta) < (kind === "eyeGap" ? 10 : 5)
  )
    return t(
      "비교 구간 대비 뚜렷한 좌우차 변화가 없습니다.",
      "No marked change in the left–right difference.",
    );
  const base = meaning(kind, delta, !!s?.cues);
  if (s?.status === "missing")
    return t(
      "같은 시각의 전사가 없어 발화와의 관계를 보류합니다.",
      "No concurrent transcript. Speech interpretation withheld.",
    );
  if (
    !Number.isFinite(delta) ||
    Math.abs(delta) < ({ tilt: 7, mouth: 10, brow: 5 } as any)[kind]
  )
    return base;
  return reading(kind, s) || base;
}
