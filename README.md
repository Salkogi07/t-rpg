# 파티 캐릭터 시트

D&D 5e(2024) 파티가 채팅으로 함께 진행하는 웹 앱임. 정적 파일만 있으며, 데이터는 Supabase에 저장되고 권한은 데이터베이스 규칙(RLS)이 결정함.

- 접속: https://salkogi07.github.io/t-rpg/
- 공개 범위: 로그인하고 승인된 사람만 볼 수 있음. 키퍼가 만든 공유 링크(`share.html`)로는 고른 이야기의 글만 읽을 수 있음
- 가입: 키퍼가 보낸 초대 링크로만 할 수 있음
- `js/config.js`의 키는 브라우저 공개용(publishable) 키임. secret 키나 service_role 키는 절대 올리지 않음
- 배포 전: css나 js를 고쳤으면 `node tools/stamp-version.mjs`를 실행한 뒤 올림. 주소에 버전이 붙어 브라우저에 남은 옛 파일이 쓰이지 않음

## 저작권 표시

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.
