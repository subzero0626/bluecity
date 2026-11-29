# 외부 에셋 라이선스 정책 (BlueCity)

기능 베이스(PR #2 도로 드래그 MVP) 통합 빌드에 외부 UI/로우폴리 에셋을 넣을 때의 규칙입니다.

현재 수용된 팩의 출처·경로 표는 [`docs/assets-licenses.md`](./assets-licenses.md)를 보세요.

## 수용 조건

다음을 **모두** 만족할 때만 `assets/`에 넣습니다.

1. **무료**이거나 프로젝트 사용이 명시적으로 허용된 라이선스
2. **출처와 라이선스가 확인**됨 (다운로드 페이지/LICENSE 파일/작성자 고지)
3. **복제·파생·재배포가 허용**되거나, 게임/프로토타입 임베드가 허용됨
4. UI 아이콘·패널용 또는 **로우폴리** 3D/2D 월드용으로 용도가 맞음

## 거부 조건

- 상업 게임에서 추출한 에셋, 또는 복제 금지(no cloning / no derivatives) 조항이 있는 팩
- 출처·라이선스 불명
- 유료 전용 / 개인 학습 전용으로만 허용된 팩
- 라이선스 문서 없이 “무료처럼 보이는” 미러/스크랩 파일

## 디렉터리 규약

```
assets/
  README.md                 # 이 폴더 안내
  registry.json             # 수용된 에셋 목록(기계 판독)
  <pack-id>/
    LICENSE                 # 원문 또는 링크+요약 (필수)
    SOURCE.md               # 출처 URL, 작성자, 확인일 (필수)
    ...files
```

## registry.json 스키마

```json
{
  "assets": [
    {
      "id": "pack-id",
      "name": "표시 이름",
      "type": "ui|lowpoly|mixed",
      "license": "CC0-1.0|CC-BY-4.0|MIT|...",
      "sourceUrl": "https://...",
      "verifiedAt": "YYYY-MM-DD",
      "notes": "선택"
    }
  ]
}
```

## 통합 절차

1. 라이선스·출처를 `LICENSE` / `SOURCE.md`에 기록
2. `registry.json`에 항목 추가
3. #2 베이스 통합 브랜치에서만 참조 경로를 연결 (복제 금지 팩은 커밋하지 않음)
4. README의 에셋 섹션에 한 줄 고지 추가 (CC-BY 등 고지 의무 시)
