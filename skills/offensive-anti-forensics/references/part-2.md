# offensive-anti-forensics (continued - part 2)

| Artifact Category     | Windows Technique                     | Linux Technique                      | MITRE ID |
|-----------------------|---------------------------------------|--------------------------------------|----------|
| Event/Syslog clearing | wevtutil cl / Clear-EventLog         | truncate -s 0 / sed -i              | T1070.001 |
| Login records          | N/A (Security log)                   | utmpdump edit / wtmp binary edit     | T1070.002 |
| Command history        | Remove PSReadline history            | unset HISTFILE / history -c          | T1070.003 |
| File deletion          | sdelete / cipher /w                  | shred -u / dd overwrite              | T1070.004 |
| Timestomping           | PowerShell Set / Timestomp / SetMACE | touch -r / debugfs ctime             | T1070.006 |
| ETW blinding           | Patch EtwEventWrite / Invoke-Phant0m | N/A                                  | T1562.001 |
| NTFS ADS hiding        | type > file:stream                   | N/A (ext4 xattr for similar)         | T1564.004 |
| Disk artifacts         | fsutil usn deletejournal             | debugfs / fstrim                     | T1070.008 |
| Network evasion        | HTTPS C2 / DoH                       | SSH tunnels / encrypted exfil        | T1573     |
| VM/Sandbox detection   | WMI queries / process checks         | dmidecode / lshw checks              | T1497.001 |

---

## Key References

- MITRE ATT&CK T1070 - Indicator Removal: https://attack.mitre.org/techniques/T1070/
- MITRE ATT&CK T1027 - Obfuscated Files or Information: https://attack.mitre.org/techniques/T1027/
- MITRE ATT&CK T1497 - Virtualization/Sandbox Evasion: https://attack.mitre.org/techniques/T1497/
- SANS Digital Forensics and Incident Response: https://www.sans.org/digital-forensics-incident-response/
- Anti-Forensics Techniques (SANS Whitepaper): https://www.sans.org/white-papers/
- Invoke-Phant0m: https://github.com/hlldz/Invoke-Phant0m
- Timestomp (Metasploit): https://docs.metasploit.com/
- SDelete (Sysinternals): https://docs.microsoft.com/en-us/sysinternals/downloads/sdelete
- NTFS Alternate Data Streams: https://docs.microsoft.com/en-us/archive/blogs/askcore/alternate-data-streams-in-ntfs
