# offensive-phishing (continued - part 2)

```python
# Generate a QR code pointing to your phishing URL
import qrcode

url = "https://login.targetcorp-portal.com/auth"
qr = qrcode.QRCode(version=1, box_size=10, border=4)
qr.add_data(url)
qr.make(fit=True)
img = qr.make_image(fill_color="black", back_color="white")
img.save("mfa_setup_qr.png")

# Embed in an email with pretext:
# "Scan this QR code with your phone to complete MFA enrollment"
```

---

## Detection / Defender View

Understanding how defenders detect phishing helps you build campaigns that realistically test those controls.

| Control Layer | Detection Method | Attacker Consideration |
|---|---|---|
| Email gateway (Proofpoint, Mimecast) | URL reputation, attachment sandbox, header analysis | Use fresh domains, time-delayed payloads, encrypted attachments |
| SPF/DKIM/DMARC enforcement | Authentication header validation | Ensure proper alignment on your sending domain |
| Link protection (SafeLinks, URL Defense) | URL rewriting and detonation at click time | Redirect chains, captcha gates before payload |
| User awareness training | Reported phishing, suspicious email buttons | Higher sophistication pretexts, spear phishing |
| EDR / endpoint controls | Payload execution blocking | Test payload execution separately; not the phishing skill's scope |
| SIEM / SOC monitoring | Bulk credential submission alerts, impossible travel | Stagger campaign waves, use residential proxies |

Defenders should look for: newly registered domains in inbound mail, DMARC failures tagged but delivered, unusual login geography after campaign windows, and spikes in password reset requests.

---

## Engagement Cheatsheet

```text
PRE-ENGAGEMENT
  [ ] Written authorization and scope document signed
  [ ] Target list approved (no out-of-scope individuals)
  [ ] Deconfliction contacts established with blue team (if not blind)
  [ ] Domain registered and aging (minimum 2 weeks, ideally 4-8)
  [ ] DNS records configured (SPF, DKIM, DMARC)
  [ ] GoPhish deployed and tested
  [ ] Landing pages cloned and functional
  [ ] Payloads tested against target email gateway (send to yourself first)

EXECUTION
  [ ] Test email sent to operator's own mailbox -- verify rendering
  [ ] Campaign launched in waves (stagger send times)
  [ ] Monitor GoPhish dashboard for opens, clicks, credential captures
  [ ] Screenshot all credential captures with timestamps
  [ ] If callback phishing: vishing team briefed and ready

POST-ENGAGEMENT
  [ ] Campaign stopped; no further emails sent
  [ ] All collected credentials securely stored and reported
  [ ] Infrastructure torn down (domains, servers, GoPhish data)
  [ ] Phishing simulation results compiled with per-department metrics
  [ ] Recommendations: email gateway tuning, DMARC enforcement, user training
```

---

## Key References

- MITRE ATT&CK T1566 -- Phishing (T1566.001 Attachment, T1566.002 Link, T1566.003 Service)
- GoPhish Documentation -- https://docs.getgophish.com
- EvilGinx2 -- https://github.com/kgretzky/evilginx2
- King Phisher -- https://github.com/rsmusllp/king-phisher
- Social Engineering Toolkit (SET) -- https://github.com/trustedsec/social-engineer-toolkit
- dnstwist -- Domain permutation engine -- https://github.com/elceef/dnstwist
- NIST SP 800-177 -- Trustworthy Email
- RFC 7208 (SPF), RFC 6376 (DKIM), RFC 7489 (DMARC)
