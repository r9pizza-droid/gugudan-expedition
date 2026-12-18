# V33 그래픽 에셋 사양

## 표준 제작 기준

- 아트 디렉션: 한국 초등학교 캠퍼스, 8bit 레트로 RPG
- 화면 기준: 가로 모드 우선
- 대상 화면: 웹 데스크톱, iPhone 가로, iPad 가로
- 기준 맵 캔버스: 1536×864px (16:9), 중앙 1366×768px 안전 영역
- iPhone 가로 안전 영역: 좌·우 `safe-area-inset` 및 64px 이상의 UI 여유 공간
- 확대·축소: 정수 배율은 Nearest Neighbor, 비정수 배율은 레이아웃에서 최소화
- 텍스트: 모든 문구와 숫자는 HTML로 표시하고 이미지에 포함하지 않음

## 학교 배경 맵 — 누락

| 파일명 | 권장 규격 | 배경 | 용도 |
| --- | ---: | --- | --- |
| `school_campus_map.png` | 1536×864 | 불투명 | 전체 연속 캠퍼스 맵 |
| `school_campus_map@2x.png` | 3072×1728 | 불투명 | 고해상도 웹·iPad 대응 |
| `school_campus_collision.json` | 좌표 데이터 | 해당 없음 | 이동 경로·장소·가림 영역 |

배경에는 학교 정문, 교실, 도서관, 놀이터, 운동장, 체육관, 명예의 전당과 하나의 연속 경로가 필요합니다. 23개 체크포인트 중심은 서로 최소 72px 간격을 확보해야 합니다. 체크포인트, 캐릭터, 자물쇠, 숫자, 텍스트는 배경 이미지에 포함하지 않습니다.

## 체크포인트 — 누락

모두 48×48px 투명 PNG이며 원형 픽셀 버튼으로 제작합니다. 숫자는 포함하지 않습니다.

| 파일명 | 상태 |
| --- | --- |
| `checkpoint_unpassed.png` | 미통과 |
| `checkpoint_current.png` | 현재 도전 |
| `checkpoint_complete.png` | 통과 완료 |
| `checkpoint_locked.png` | 잠금 |
| `checkpoint_stage_complete.png` | 단계 완료 |
| `checkpoint_final_mission.png` | 최종 미션 |

## 보상 에셋 — 누락

| 파일명 | 규격 | 배경 |
| --- | ---: | --- |
| `flag_stage_1.png` ~ `flag_stage_3.png` | 48×64 | 투명 |
| `reward_star.png` | 48×48 | 투명 |
| `reward_medal.png` | 48×48 | 투명 |
| `reward_trophy.png` | 64×64 | 투명 |
| `reward_crown.png` | 64×48 | 투명 |
| `sparkle_00.png` ~ `sparkle_05.png` | 48×48 | 투명 |
| `reward_reveal_00.png` ~ `reward_reveal_07.png` | 96×96 | 투명 |

## 게임 UI 에셋 — 누락

9-slice 대상은 모서리와 테두리가 8px 단위로 끊기도록 제작합니다.

| 파일명 | 권장 규격 | 배경 | 9-slice |
| --- | ---: | --- | --- |
| `ui_dialog_frame.png` | 96×96 | 투명 | 24px |
| `ui_mission_frame.png` | 96×96 | 투명 | 24px |
| `ui_result_frame.png` | 96×96 | 투명 | 24px |
| `ui_button_primary.png` | 64×48 | 투명 | 16px |
| `ui_button_secondary.png` | 64×48 | 투명 | 16px |
| `ui_speech_bubble.png` | 96×96 | 투명 | 24px, 꼬리 별도 영역 |
| `ui_progress_track.png` | 64×16 | 투명 | 8px |
| `ui_progress_fill.png` | 64×16 | 투명 | 8px |

UI 이미지에 텍스트, 숫자, 상태 메시지를 포함하지 않습니다. 크림색 테두리는 라이트·다크 모드에서 모두 4.5:1 이상의 텍스트 대비를 방해하지 않아야 합니다.
