# RoleplayX 연동

adapter.py는 테스트용 가정이며 운영 연결은 검증하지 않았다. tests/test_host.py로 최종 전사·철회·중복·원래 시각 보존을 확인한다.

호스트에서 personaRunId를 외부 실행 키로 보낸다. generation과 id로 발화 ID를 구성하고 sequence와 updatedSequence 순으로 정렬한다. 동일 발화는 높은 revision만 채택한다. canonicalText와 실제 세션 시작 기준 startMs, endMs가 필요하다. 봇 출력과 참가자 마이크를 별도 트랙으로 수집하고 speaker 값을 보존해야 한다. 실제 호스트의 트랙 분리나 재생 시계 변환은 포함하지 않았다. 호스트 DB에 접근하지 않는다.

## 카메라 및 승인 리포트 연결 예제

Observer 쪽 구현과 호스트에서 가져다 쓸 모듈이다. RoleplayX 운영 서비스에는 배포하지 않았다. 기존 adapter.py는 전사 변환용 모의 계약이다.

1. Observer에서 REST=1 및 REST_KEYS를 설정한다. [연동 설명](../../docs/연동.md)을 참고한다. 같은 서버의 인증된 호스트 라우트에서 사용자별 대화 소유권과 수집 동의, 녹화 동의를 각각 확인한다. 키는 서버에서만 읽고 테넌트별로 분리한다. 실행 재시도마다 고유한 conversationId를 사용한다.
2. npm run build 후 dist의 observer-camera.js, assets, wasm, *.task, yunet.onnx를 호스트와 같은 HTTPS 출처의 루트 경로에 제공한다. 호스트의 index.html은 유지한다. 카메라 접근과 WebAssembly 및 모듈 워커를 허용한다.
3. 아래 예제의 postJSON과 postVideo는 호스트의 인증된 POST 함수다. 실패 시 예외를 던지도록 연결한다. 기존 카메라 스트림이 있으면 stream으로 넘긴다. 생략하면 모듈이 카메라를 열고 종료한다. 여러 얼굴이 있으면 SDK는 화자를 임의 지정하지 않는다. 다인 영상의 인물 선택은 Observer 검토 화면에서 한다.

~~~js
import { startObservation, mountFeedback } from '/observer-camera.js'
const stop = await startObservation({
  consent: analyticsConsent, record: recordingConsent, stream: participantStream,
  clock: () => conversationElapsedMs(),
  send: batch => postJSON('observations', batch),
  upload: blob => postVideo('recording', blob),
  onError: showCollectionError
})
// 대화 종료 시 전송 완료를 기다린 뒤 결과를 요청한다.
await stop()
~~~

카메라 준비 후 녹화와 대화의 시작 시각을 맞춘다. 중간 시작 영상의 시차를 자동 보정하지 않는다. 녹화는 브라우저 메모리에 모아 종료 시 업로드하므로 짧은 세션에 사용한다. SDK는 참가자 영상만 녹화하며 음성은 넣지 않는다. 전사는 호스트에서 독립적으로 전달한다. 분석 전용 모드에서는 원본 영상과 얼굴 좌표를 업로드하지 않는다. 저장 항목과 보관 기한, 삭제 절차를 참여자에게 알리고 호스트와 Observer 양쪽에서 삭제를 관리한다.

~~~js
// Node.js 서버. 각 주석에 해당하는 호스트 라우트에서 호출한다.
import { observerBridge } from './bridge.mjs'
const open = observerBridge(process.env.OBSERVER_TOKEN)
const run = await open(conversationId)
// POST observations
await run.observations(batch)
// 최종 발화 또는 정정 이벤트. 시각은 대화 시작 기준 밀리초다.
await run.utterance({id, revision, speakerId, startMs, endMs, text, withdrawn})
// POST recording. 서버가 동의를 확인한 경우에만 한 번 호출한다.
const {jobId} = await run.recording(blob, verifiedRecordingConsent)
// 결과 조회 시 실행한다. 기존 detailedFeedback과 점수를 유지한다.
const result = await run.supplement(feedbackResult)
~~~

녹화는 GET /v1/jobs/{jobId}에서 done을 확인한다. Observer의 최근 세션에서 검토 후 평가자가 승인한다. 관찰값이나 전사가 변경되면 승인 상태를 다시 조회한다. 승인 전에는 observerStatus가 pending이고 승인 후에는 observerSupplement에 버전과 승인 시각, nonverbal이 들어간다. 연동 장애 시 원본 보고서를 유지하고 보완 자료 조회 실패를 표시한다.

~~~js
// /feedback/:conversationId 의 기존 피드백 아래 전용 빈 요소에 표시한다.
// React에서는 useEffect 정리 시 반환된 함수를 호출한다.
const unmount = await mountFeedback(container, result)
~~~

독립된 테스트 인스턴스에서 PORT와 OBSERVER_TOKEN을 지정해 node tests/bridge.mjs를 실행하면 대화 중복 생성 방지, 발화 연결, 승인 및 승인 해제를 검증한다. Chromium과 Playwright가 있다면 python tests/camera_feedback.py <인물사진경로>로 모의 카메라 수집, 영상 변환 및 리포트 출력을 검사한다.
