# hunt-websocket — Pattern Library

> Cited public examples behind `hunt-websocket`. The **8 cited below** are clickable, content-verified HackerOne disclosures; the methodology an operator runs lives in `skills/hunt-websocket/SKILL.md`. This skill previously asserted `report_count: 11` with no backing corpus in this directory; it is now reconciled to what is actually cited (8), per the convention in this directory's README.

## Cited Public Examples

### Cross-Site WebSocket Hijacking (missing Origin check)
- **Source:** A docs product accepted a cross-origin WebSocket handshake and let an attacker's page ride the victim's session (<https://hackerone.com/reports/535436>, $800). The same class in a realtime framework's default deployment (<https://hackerone.com/reports/931197>), a handshake vulnerable to CSRF that leaked the XSRF token and sensitive stream data (<https://hackerone.com/reports/915541>), and two older canonical reports (<https://hackerone.com/reports/211283>, <https://hackerone.com/reports/178990>).
- **Pattern shape:** Browsers do not enforce same-origin policy on WebSocket handshakes. If the server authenticates the upgrade by cookie and never checks `Origin`, any site the victim visits can open a socket as them and read everything streamed back.
- **Key trick:** Replay the handshake cross-origin from a page you control with the victim's cookies; if the socket opens, read frames and screenshot the data. CSWSH is the websocket bug that pays most often because Origin checks are almost never added by default.

### Authorization and data exposure inside the socket
- **Source:** A ride-hailing app exposed trip identifiers in WebSocket responses to drivers (<https://hackerone.com/reports/2209750>). A commerce platform's internal events socket let a staff account with no permissions subscribe to conversations (<https://hackerone.com/reports/1023669>). GraphQL introspection ran over an unauthenticated WebSocket connection (<https://hackerone.com/reports/862835>).
- **Pattern shape:** The HTTP routes get the authorization review; the socket's subscribe/publish channels often do not. Per-message authorization, tenant isolation, and introspection gating all have to be re-implemented for the WS path, and usually are not.
- **Key trick:** Enumerate channels and message types from the JS bundle, then subscribe as a low-privilege or anonymous user to everything the app offers. IDOR over a socket looks exactly like IDOR over REST: increment the identifier in the subscription frame.
