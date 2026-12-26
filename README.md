# Studio Drum (스튜디오 드럼 PWA)

모바일·폴더블·태블릿·데스크톱에 최적화된 오프라인 스튜디오 가상 드럼 PWA입니다.

- **라이브 URL**: https://devsunni.github.io/drum-pwa/

## 주요 기능
- **드럼킷 / 패드 듀얼 뷰 전환 탭**: 상단 세그먼트 탭에서 실제 원형 오버헤드 드럼 세트(`드럼킷`, 기본 시작 화면)와 10패드 그리드(`패드`)를 즉시 전환
- **10패드 스튜디오 드럼 킷**: Kick, Snare, Rimshot, Closed Hi-Hat, Open Hi-Hat(Closed Hi-Hat 타격 시 즉시 뮤트되는 리얼 Choke 그룹), Crash, Ride, High/Mid/Floor Tom
- **3종 스튜디오 사운드 프리셋**: Acoustic Studio · Electronic 808 · Lo-Fi Jazz
- **무잡음·무클리핑 Web Audio 엔진**: DC 블로커(24Hz HPF), 마스터 `DynamicsCompressorNode`, `tanh` 소프트 클리퍼 리미터, 클릭 없는 AR 엔벨로프, 고속 연타 보이스 스틸링
- **내장 메트로놈 & 그루브 & 루프 녹음**: 40–220 BPM, Tap Tempo, 4박 시각 인디케이터, 5종 16스텝 그루브(Rock 8, Funk, Lo-Fi, House, Jazz), 원터치 녹음·루프 재생
- **네이티브 터치 & 오프라인 PWA**: 멀티터치(`pointerdown`, `touch-action: none`), 롱프레스/컨텍스트 메뉴 차단, `manifest.webmanifest` + `sw.js` 오프라인 프리캐시

## 키보드 단축키
| 패드 | 단축키 | 패드 | 단축키 |
|---|---|---|---|
| Crash | `Q` (`U`) | Closed HH | `A` (`J`) |
| Open HH | `W` (`I`) | Snare | `S` (`K`) |
| High Tom | `E` (`O`) | Kick | `Space` (`D`) |
| Mid Tom | `R` (`P`) | Rimshot | `F` (`L`) |
| Ride | `T` (`[`) | Floor Tom | `G` (`;`) |

- `1` / `2` / `3`: 키트 프리셋 전환 (Acoustic / 808 / Lo-Fi)
- `M`: 메트로놈 토글 · `H`: 키 힌트 토글 · `Esc`: 모든 재생 정지

## 설치 방법
- **Android Chrome / 삼성 인터넷**: 브라우저 메뉴 → **홈 화면에 추가 / 앱 설치**
- **iPhone / iPad Safari**: 공유 버튼 → **홈 화면에 추가**
- **PC Chrome / Edge**: 주소창 설치 아이콘 클릭

## 자동화 테스트
```powershell
node --test tests/drum-pwa.test.js
```
