# Security

Report a vulnerability privately through [GitHub](https://github.com/ozencb/tabrega/security/advisories/new). Please do not open a public issue for it.

Fixes go into the latest release only.

Tabrega has no user accounts by design, so anyone who can reach it can change its library. That alone is not a vulnerability. These are:

- another website changing or reading the library through your browser
- a linked collection or song file running code, or reaching files outside its folder
- a link that reaches private network addresses while `ALLOW_PRIVATE_SOURCES` is off
