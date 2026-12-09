---
name: payment-gateway-forge
description: Forge payment gateway transactions using extracted API keys, HMAC secrets, or SOAP credentials. Use when the user mentions payment forge, gateway bypass, T1Pagos, ClaroPay, Inbursa, Prosa, eGlobal.
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: payment-gateway-forge
description: Forge payment gateway transactions using extracted API keys, HMAC secrets, or SOAP credentials. Use when the user mentions payment forge, gateway bypass, T1Pagos, ClaroPay, Inbursa, Prosa, eGlobal.
---

# Payment Gateway Forge

## Known gateway creds (from Claroshop engagement)
- **Inbursa/Prosa**: `inbursa01` / `FO7gnoGg9KGqxjNjWkRt` @ `easygetpaid.prosa.com.mx`
- **ClaroPay SOAP**: `CLAROSHOP` / `eMzO3apEphEkcBzQRuba`
- **T1Pagos**: JWT RS256 tokens in ConfigMaps
- **PayPal NVP LIVE**: `patricia.garcia_api1.decompras.com` / `Y2URTNUSSA3D8FDK`
- **Conekta**: webhook without signature validation

## Attack vectors
1. **Direct charge**: POST to gateway with stolen merchant creds
2. **Webhook injection**: fake payment notification → order marked paid
3. **Refund abuse**: initiate refund to attacker-controlled account
4. **CLABE generation**: create CLABEs via SPEI API for fund collection

## SOAP WS-Security template
```xml
<soapenv:Header>
  <wsse:Security>
    <wsse:UsernameToken>
      <wsse:Username>CLAROSHOP</wsse:Username>
      <wsse:Password>eMzO3apEphEkcBzQRuba</wsse:Password>
    </wsse:UsernameToken>
  </wsse:Security>
</soapenv:Header>
```
