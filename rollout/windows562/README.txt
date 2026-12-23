BLACKSWAN TEAM | Windows 5.6.2 compatibility repair
Keep the server at 5.6.1. Leave the old Windows release unpublished.
Use a trusted offline Windows PC. Extract this ZIP into a fresh local folder.
Run Build-562.cmd. When prompted paste the path of the existing private folder
containing update-private.pem and update-public.pem. Leave the key files there.
Never paste their contents. No new keys are needed or created.
The builder checks your existing public key against the VPS fingerprint.
It leaves 5.6.1 intact and creates new signed outputs under out and Ready-5.6.2.
Only the setup EXE inside Ready-5.6.2/Employees is for installation.
The EXE inside Update-Center is for the owner's release upload after testing.
Verify the hashes in Ready-5.6.2/SHA256SUMS.txt. Internal update signing does
not include Microsoft Authenticode. Respect Windows security warnings.
Close BlackSwan before testing. If a different installed build is detected,
stop and preserve the existing workspace. Never delete local data to force setup.
Test on an isolated Windows VM with WebView2, .NET Framework 4.8 and private
staging DNS for the company hostname before distribution. Check startup,
connection, login, shortcuts, reports, future updates and recovery.
