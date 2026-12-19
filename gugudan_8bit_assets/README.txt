구구단 원정대 8bit 레트로 웹앱 에셋 패키지
================================================

[폴더 구성]
1. 01_background/
   - school_adventure_map.png : 가로형 8bit 한국 초등학교 모험 맵 배경 (1344x756px PNG)

2. 02_checkpoints/ (모두 48x48px 투명 PNG, 픽셀 유지)
   - checkpoint_01_incomplete.png    : 미통과
   - checkpoint_02_current.png       : 현재 도전 가능 (금빛)
   - checkpoint_03_completed.png     : 통과 완료 (초록 체크)
   - checkpoint_04_locked.png        : 잠금 (자물쇠)
   - checkpoint_05_stage_clear.png   : 단계 완료 (깃발)
   - checkpoint_06_final_mission.png : 최종 미션 (트로피)
   - checkpoints_sheet_raw.png       : 원본 시트

3. 03_rewards/ (개별 투명 PNG)
   - reward_flag_stage1.png : 1단계 완료 깃발 (초록)
   - reward_flag_stage2.png : 2단계 완료 깃발 (파랑)
   - reward_flag_stage3.png : 3단계 완료 깃발 (노랑)
   - reward_star.png        : 별
   - reward_medal_gold.png  : 금메달
   - reward_medal_silver.png: 은메달
   - reward_medal_bronze.png: 동메달
   - reward_trophy.png      : 금빛 트로피
   - reward_crown.png       : 최종 구구단 왕관
   - reward_sparkle_1.png   : 반짝임 효과 1
   - reward_sparkle_2.png   : 반짝임 효과 2
   - reward_sparkle_3.png   : 반짝임 효과 3
   - rewards_sheet_raw.png  : 원본 시트

4. 04_ui/ (개별 투명 PNG, 8bit 픽셀 강화 버전)
   - ui_mission_window.png : 미션 선택창
   - ui_dialogue_box.png   : 대화창
   - ui_speech_bubble.png  : 말풍선
   - ui_clear_window.png   : 통과 결과창
   - ui_reward_window.png  : 보상 획득창
   - ui_complete_frame.png : 완료 표시 프레임
   - ui_btn_default.png    : 기본 버튼
   - ui_btn_active.png     : 선택 상태 버튼
   - ui_btn_disabled.png   : 비활성 버튼
   - ui_progress_bar.png   : 진행 막대 (빈 바 + 채워진 바)
   - ui_sheet_raw.png      : 원본 시트

[웹앱 적용 팁]
- CSS에서 `image-rendering: pixelated;` 속성을 적용하면 확대 시에도 또렷한 도트 느낌을 유지할 수 있습니다.
- 창(Window) 및 버튼 UI 에셋은 `border-image-slice` (9-slice) 속성을 활용해 내용 길이에 맞게 자연스럽게 확장해 사용하세요.
