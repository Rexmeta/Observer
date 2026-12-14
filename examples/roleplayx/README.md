# RoleplayX 모의 계약

실제 대상 브랜치, 인증 정보, RoleplayBot 이벤트 계약을 제공받지 않았다. adapter.py는 테스트용 가정이며 운영 연결은 검증하지 않았다. tests/test_host.py로 최종 전사·철회·중복·원래 시각 보존을 확인한다.

호스트에서 personaRunId를 외부 실행 키로 보낸다. generation과 id로 발화 ID를 구성하고 sequence와 updatedSequence 순으로 정렬한다. 동일 발화는 높은 revision만 채택한다. canonicalText와 실제 세션 시작 기준 startMs, endMs가 필요하다. 봇 출력과 참가자 마이크를 별도 트랙으로 수집하고 speaker 값을 보존해야 한다. 실제 호스트의 트랙 분리나 재생 시계 변환은 포함하지 않았다. 호스트 DB에 접근하지 않는다.
