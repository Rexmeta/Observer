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
