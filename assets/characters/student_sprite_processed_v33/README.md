# V33 가공 학생 스프라이트

`../student_sprite_assets/` 원본을 덮어쓰지 않고 48×64px 투명 PNG로 규격화한 산출물입니다.

- 공통 캔버스: 48×64px
- 공통 발 기준점: `(24, 62)`
- 공통 배율: 0.28
- 축소 방식: Nearest Neighbor
- 좌우 기준: 가시 프레임의 중앙을 x=24에 정렬
- 세로 기준: 일반 동작은 y=62에 발을 고정하고, 점프는 공통 `0, -4, -10, -4px` 높이 변화 적용
- 대기 프레임: `walk_front/frame_01.png`

## 폴더

- `boy/`, `girl/`: 동작별 4개 PNG 프레임
- `boy_48x64_sheet.png`, `girl_48x64_sheet.png`: 8열×5행 규격화 시트
- `all_characters_48x64.png`: 남녀 규격화 시트 비교본
- `animations.json`: 프레임 경로, 속도, 원본·출력 범위, 발 기준점
- `previews/`: 4배 Nearest Neighbor GIF
- `preview.html`: 전체 동작 애니메이션 미리보기

## 재생성

Pillow가 있는 Python 3 환경에서 프로젝트 루트 기준으로 실행합니다.

```sh
python3 tools/process_student_sprites_v33.py
```

원본 시트와 manifest는 수정하지 않습니다.
