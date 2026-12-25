#!/usr/bin/env python3
"""Real helper/process regression tests. All files and processes are test-owned."""
import json
import os
from pathlib import Path
import select
import signal
import shutil
import subprocess
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]


def js(code):
    return json.loads(subprocess.check_output(["node", "-e", code], cwd=ROOT, text=True))


LIB = js("""
const fs=require('fs'),vm=require('vm');
const S=require('./Settings.js'), R=require('./Roots.js');
const source=fs.readFileSync('ai/AiBackend.js','utf8');
const start=source.indexOf('var OUTPUT_GUARD_PROGRAM =');
let c={};vm.createContext(c);vm.runInContext(source.slice(start,source.indexOf('// argv behind',start)),c);
console.log(JSON.stringify({reader:S.FILE_READER_PROGRAM,writer:S.FILE_WRITER_PROGRAM,
  metadata:R.INDEX_META_PROGRAM,guard:c.OUTPUT_GUARD_PROGRAM}));
""")


def helper(name, *args):
    return ["perl", "-e", LIB[name], "--", *map(str, args)]


def run(argv):
    return subprocess.run(argv, capture_output=True, text=True, timeout=8)


class SettingsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="omni-settings-")
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.path = self.directory / "state.json"

    def write(self, ops, limit=65536):
        return run(helper("writer", self.directory, self.path, limit, json.dumps(ops)))

    def test_missing_and_refused_reads_differ(self):
        self.assertEqual(run(helper("reader", self.path, 100)).returncode, 2)
        self.path.write_text("x" * 101)
        self.assertEqual(run(helper("reader", self.path, 100)).returncode, 1)
        self.path.unlink()
        os.mkfifo(self.path)
        self.assertEqual(run(helper("reader", self.path, 100)).returncode, 1)

    def test_patch_preserves_unknown_and_nested_keys(self):
        self.path.write_text('{"custom":42,"models":{"pi":"a","codex":"b"}}')
        r = self.write([{"path": ["models", "pi"], "value": "c"}])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(self.path.read_text()), {"custom": 42, "models": {"pi": "c", "codex": "b"}})
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        r = self.write([{"path": ["models", "pi"], "remove": True}])
        self.assertEqual(json.loads(r.stdout)["models"], {"codex": "b"})

    def test_concurrent_writers_and_defaults(self):
        self.path.write_text('{"appsView":"grid","custom":42}')
        processes = []
        for i in range(8):
            ops = [{"path": ["models", str(i)], "value": i},
                   {"path": ["appsView"], "value": "list", "missingOnly": True}]
            processes.append(subprocess.Popen(helper("writer", self.directory, self.path, 65536, json.dumps(ops)), stdout=subprocess.PIPE, stderr=subprocess.PIPE))
        for p in processes:
            _, err = p.communicate(timeout=8)
            self.assertEqual(p.returncode, 0, err)
        self.assertEqual(json.loads(self.path.read_text()), {"appsView": "grid", "custom": 42, "models": {str(i): i for i in range(8)}})

    def test_invalid_or_large_files_are_unchanged(self):
        for original in ["", "{", "[]", "null", "1", '{"large":"' + "a" * 200 + '"}']:
            with self.subTest(original=original):
                self.path.write_text(original)
                r = self.write([{"path": ["appsView"], "value": "grid"}], 100)
                self.assertNotEqual(r.returncode, 0)
                self.assertEqual(self.path.read_text(), original)

    def test_symlinks_and_bad_lock_are_refused(self):
        target = self.directory / "target"
        target.write_text('{"keep":true}')
        self.path.symlink_to(target)
        self.assertEqual(run(helper("reader", self.path, 100)).returncode, 1)
        self.assertNotEqual(self.write([]).returncode, 0)
        self.assertTrue(self.path.is_symlink())
        self.assertEqual(target.read_text(), '{"keep":true}')
        self.path.unlink()
        lock = Path(str(self.path) + ".lock")
        lock.unlink()
        lock.symlink_to(target)
        self.assertNotEqual(self.write([]).returncode, 0)
        self.assertEqual(target.read_text(), '{"keep":true}')

    def test_write_failure_is_not_success(self):
        # The destination cannot be replaced, and failure must reach the UI.
        self.path.mkdir()
        self.assertNotEqual(self.write([{"path": ["x"], "value": 1}]).returncode, 0)
        self.assertEqual(list(self.directory.glob(".settings.*")), [])

    def test_symlinked_and_group_writable_directories_still_save(self):
        real = self.directory / "real"
        real.mkdir()
        link = self.directory / "link"
        link.symlink_to(real)
        path = link / "state.json"
        r = run(helper("writer", link, path, 65536, json.dumps([{"path": ["a"], "value": 1}])))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads((real / "state.json").read_text()), {"a": 1})
        real.chmod(0o775)
        r = run(helper("writer", real, real / "state.json", 65536, json.dumps([{"path": ["b"], "value": 2}])))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads((real / "state.json").read_text()), {"a": 1, "b": 2})
        self.assertEqual(real.stat().st_mode & 0o022, 0)

    def test_remove_on_missing_parent_creates_nothing(self):
        self.path.write_text('{"keep":1}')
        r = self.write([{"path": ["p", "q"], "remove": True}])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(self.path.read_text()), {"keep": 1})

    def test_stale_temp_files_are_removed(self):
        old = self.directory / ".settings.AbCd1234"
        fresh = self.directory / ".settings.ZyXw9876"
        other = self.directory / ".settings.notmatching"
        for f in (old, fresh, other):
            f.write_text("x")
        os.utime(old, (time.time() - 600,) * 2)
        os.utime(other, (time.time() - 600,) * 2)
        r = self.write([{"path": ["a"], "value": 1}])
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertFalse(old.exists())
        self.assertTrue(fresh.exists())
        self.assertTrue(other.exists())

    def test_read_contract_and_store_do_not_reset_on_failure(self):
        result = js(r"""
const fs=require('fs'),vm=require('vm'),Settings=require('./Settings.js');
const src=fs.readFileSync('SettingsStore.qml','utf8');
const fn=src.match(/^  function applyState\([^]*?^  }/m)[0];
let saves=0;
const store={stateData:{keep:42},menu:{},stateWritable:true,error:''};
const c={store,Settings,stateWriteProc:{save(){saves++}}};vm.createContext(c);vm.runInContext(fn,c);
const cases=[[1,0],[124,0],[0,1]];
for(const [code,status] of cases)c.applyState('',code,status);
console.log(JSON.stringify({state:store.stateData,saves,writable:store.stateWritable,
  missing:Settings.readObject('',2,0), empty:Settings.readObject('',0,0)}));
""")
        self.assertEqual(result["state"], {"keep": 42})
        self.assertEqual(result["saves"], 0)
        self.assertFalse(result["writable"])
        self.assertTrue(result["missing"]["missing"])
        self.assertFalse(result["empty"]["ok"])


class ModelTests(unittest.TestCase):
    def test_jsonc_strings_and_comments(self):
        result = js(r'''
const M=require('./MenuModel.js');
const value={label:'a,} b,]',action:'printf "x,}"; # /*literal*/ // literal',url:'https://a/b',quoted:'"\\'};
const original=JSON.stringify(value);
const withComments='/*start*/'+original.slice(0,-1)+', // trailing\n}';
console.log(JSON.stringify([JSON.parse(M.stripJsonc(original)),JSON.parse(M.stripJsonc(withComments))]));
''')
        self.assertEqual(result[0], result[1])
        self.assertEqual(result[0]["label"], "a,} b,]")
        self.assertIn('x,}', result[0]["action"])

    def test_mtime_expiry_pruning_and_closed_menu(self):
        result = js(r'''
const fs=require('fs'),vm=require('vm');
const src=fs.readFileSync('FileSearchController.qml','utf8');
const fn=name=>src.match(new RegExp('^  function '+name+'\\([^]*?^  }','m'))[0];
const searcher={menu:{opened:true,rebuildDisplay(){}},fileResults:[{path:'/a'},{path:'/b'}],
 fileMtimes:{'/a':1,'/gone':2},fileMtimeReadAt:{'/a':90000,'/gone':90000},mtimeTtlMs:30000,fileSearchGen:2,fileResultsVersion:0};
const statProc={running:false};
const c={searcher,statProc,Date:{now:()=>100000}};vm.createContext(c);
vm.runInContext(fn('fetchFileMtimes')+'\n'+fn('applyFileMtimes'),c);
c.fetchFileMtimes(); const first=statProc.paths;
statProc.running=false;searcher.fileMtimeReadAt['/a']=1;c.fetchFileMtimes();const expired=statProc.paths;
c.applyFileMtimes({'/a':99},['/a','/b']);
statProc.running=false;searcher.menu.opened=false;c.fetchFileMtimes();
console.log(JSON.stringify({first,expired,cache:searcher.fileMtimes,readAt:searcher.fileMtimeReadAt,closedStarted:statProc.running}));
''')
        self.assertEqual(result["first"], ["/b"])
        self.assertEqual(result["expired"], ["/a", "/b"])
        self.assertEqual(result["cache"], {"/a": 99})
        self.assertEqual(result["readAt"], {"/a": 100000, "/b": 100000})
        self.assertFalse(result["closedStarted"])

    def test_mtime_refreshes_after_ttl_retrigger_and_reopen(self):
        # The live scenarios: a file changes on disk; the same query is asked
        # again after the TTL, and after closing and reopening the menu.
        result = js(r'''
const fs=require('fs'),vm=require('vm');
const src=fs.readFileSync('FileSearchController.qml','utf8');
const fn=name=>src.match(new RegExp('^  function '+name+'\\([^]*?^  }','m'))[0];
const FileSearch=require(process.cwd()+'/FileSearch.js');
let now=1e12, disk={'/p':100}, stats=0;
const searcher={menu:{opened:true,rebuildDisplay(){}},fileResults:[],fileMtimes:{},fileMtimeReadAt:{},mtimeTtlMs:30000,
  fileSearchGen:3,fileResultsVersion:0,fileResultsKey:'',fileSearching:false,fileRerunPending:false,liveNext:null,livePending:false,
  rootOnline(){return true},fileSearchSpec(){return {key:'q'}}};
const proc=()=>({running:false});
const statProc=proc();
const c={searcher,statProc,FileSearch,Date:{now:()=>now},fileDebounce:{stop(){},restart(){}},
  dirSearchProc:proc(),fileSearchProc:proc(),indexSearchProc:proc(),liveSearchProc:proc()};
vm.createContext(c);
for(const n of ['requestFileSearch','publish','fetchFileMtimes','applyFileMtimes','cancelFileSearch']){
  vm.runInContext(fn(n),c);searcher[n]=c[n];}
// A stat run that reads the fake disk when it "exits".
function finishStat(){ if(!statProc.running) return; stats++;
  const out=statProc.paths.map(p=>disk[p]+'\t'+p+'\0').join('');
  statProc.running=false;
  if(statProc.gen===searcher.fileSearchGen) c.applyFileMtimes(FileSearch.parseStatLines(out),statProc.paths);
  c.fetchFileMtimes(); finishStat(); }
const shown=()=>searcher.fileResults[0].mtimeMs;
c.publish([{path:'/p'}],'q','s'); finishStat(); const first=shown();
disk['/p']=200; now+=10000; c.requestFileSearch(); finishStat(); const withinTtl=shown();
now+=25000; c.requestFileSearch(); finishStat(); const afterTtl=shown();
// Close and reopen: results and cache are gone, the next search asks again.
disk['/p']=300; searcher.menu.opened=false; c.cancelFileSearch(); searcher.fileResults=[]; searcher.fileResultsKey='';
const cleared=[Object.keys(searcher.fileMtimes).length,Object.keys(searcher.fileMtimeReadAt).length];
searcher.menu.opened=true; c.publish([{path:'/p'}],'q','s'); finishStat(); const reopened=shown();
console.log(JSON.stringify({first,withinTtl,afterTtl,cleared,reopened,stats}));
''')
        self.assertEqual(result["first"], 100000)
        self.assertEqual(result["withinTtl"], 100000)
        self.assertEqual(result["afterTtl"], 200000)
        self.assertEqual(result["cleared"], [0, 0])
        self.assertEqual(result["reopened"], 300000)
        self.assertEqual(result["stats"], 3)


class IndexTests(unittest.TestCase):
    def test_metadata_reuse_and_index_replacement(self):
        with tempfile.TemporaryDirectory(prefix="omni-meta-") as d:
            path = Path(d) / "root.idx"
            path.write_bytes(b"/a\0/b\0unfinished")
            command = helper("metadata", path, 65536, 0)
            self.assertEqual(run(command).stdout, "2")
            meta = Path(str(path) + ".meta")
            signature = meta.read_text().split("\t")[0]
            # A matching sidecar is actually used; the index is not recounted.
            meta.write_text(signature + "\t123\n")
            self.assertEqual(run(command).stdout, "123")
            replacement = Path(d) / "new.idx"
            replacement.write_bytes(b"/c\0")
            replacement.replace(path)
            self.assertEqual(run(command).stdout, "1")
            self.assertNotEqual(meta.read_text().split("\t")[0], signature)
            self.assertNotEqual(run(helper("metadata", path, 1, 0)).returncode, 0)


def stopped(pid):
    try:
        return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0] == "Z"
    except (FileNotFoundError, ProcessLookupError):  # gone before the open, or before the read
        return True


def soon_stopped(pid, seconds=2):
    """A killed process takes a moment to go."""
    deadline = time.monotonic() + seconds
    while not stopped(pid) and time.monotonic() < deadline:
        time.sleep(0.01)
    return stopped(pid)


class SupervisorTests(unittest.TestCase):
    def scenario(self, kind):
        code = """
import os,signal,time
signal.signal(signal.SIGTERM,signal.SIG_IGN)
child=os.fork()
if child==0:
    time.sleep(30)
    os._exit(0)
print(str(os.getpid())+' '+str(child),flush=True)
"""
        code += {"cancel": "time.sleep(30)", "timeout": "time.sleep(30)",
                 "overflow": "print('x'*5000,flush=True);time.sleep(30)",
                 "normal": "os._exit(0)"}[kind]
        argv = helper("guard", 10000, 1024, 1000, 4096, "--", "python3", "-u", "-c", code)
        if kind == "timeout":
            argv = ["timeout", "-k", "2", "1", *argv]
        p = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True)
        owned = []
        try:
            self.assertTrue(select.select([p.stdout], [], [], 3)[0], "test child did not start")
            owned = list(map(int, p.stdout.readline().split()))
            self.assertEqual(len(owned), 2)
            if kind == "cancel":
                p.send_signal(signal.SIGTERM)
            p.communicate(timeout=4)
            self.assertEqual(p.returncode, {"normal": 0, "cancel": 143, "overflow": 143, "timeout": 124}[kind])
            self.assertTrue(all([soon_stopped(pid) for pid in owned]), f"surviving children: {owned}")
        finally:
            if p.poll() is None:
                p.kill()
            p.communicate(timeout=3)
            for pid in owned:
                if not stopped(pid):
                    os.kill(pid, signal.SIGKILL)

    def test_cancel(self):
        self.scenario("cancel")

    def test_timeout(self):
        self.scenario("timeout")

    def test_output_limit(self):
        self.scenario("overflow")

    def test_exit_while_consumer_is_slow_loses_nothing(self):
        # SIGCHLD lands while the guard is blocked writing to a slow consumer.
        script = "head -c 148000 /dev/zero | tr '\\0' a | fold -w 80"
        expected = len(run(["sh", "-c", script]).stdout)
        for _ in range(8):
            p = subprocess.Popen(helper("guard", 10000, 1 << 24, 1000, 4096, "--", "sh", "-c", script),
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
            time.sleep(1)
            out, _err = p.communicate(timeout=10)
            self.assertEqual(len(out), expected)
            self.assertEqual(p.returncode, 0)

    def test_normal_exit_cleans_inherited_pipes(self):
        self.scenario("normal")



class KeybindingRecordsTests(unittest.TestCase):
    """The keybinding list is run when picked: only a whole list is read."""
    SCRIPT = subprocess.check_output(["node", "-e",
        "process.stdout.write(require('./MenuModel.js').keybindingsRecordsScript())"], cwd=ROOT, text=True)

    def collect(self, helper_body, timeout=25, knows_records=True):
        with tempfile.TemporaryDirectory() as tmp:
            fake = Path(tmp) / "omarchy-menu-keybindings"
            if knows_records:
                # As on Omarchy 4.6: --records prints the list.
                helper_body = 'if [[ $1 == --records ]]; then\n' + helper_body + '\nfi'
            fake.write_text("#!/bin/bash\n" + helper_body + "\n")
            fake.chmod(0o700)
            env = dict(os.environ, PATH=tmp + ":" + os.environ["PATH"])
            p = subprocess.run(["bash", "-c", self.SCRIPT], capture_output=True, text=True, env=env, timeout=timeout)
        code = ("const M=require('./MenuModel.js');const t=require('fs').readFileSync(0,'utf8');"
                "const b=M.completeKeybindingsOutput(t,%d,0);"
                "console.log(JSON.stringify(b===null?null:M.parseKeybindingsRecords(b).entries))") % p.returncode
        return json.loads(subprocess.check_output(["node", "-e", code], cwd=ROOT, text=True, input=p.stdout))

    def test_whole_list_is_read(self):
        entries = self.collect("printf 'SUPER + T   → Term\\texec\\tomarchy-launch-terminal --new\\n'")
        self.assertEqual(entries, [{"label": "SUPER + T   → Term", "dispatcher": "exec", "arg": "omarchy-launch-terminal --new"}])

    def test_failed_helper_is_rejected_even_with_output(self):
        self.assertIsNone(self.collect("printf 'SUPER + T   → Term\\texec\\tomarchy-launch-ter'; exit 3"))

    def test_output_over_the_ceiling_is_rejected(self):
        self.assertIsNone(self.collect(
            "for i in $(seq 1 30000); do printf 'SUPER + T   → T %s\\texec\\tcmd --arg-%s\\n' $i $i; done"))

    def test_output_exactly_at_the_ceiling_is_read(self):
        # 1048576 bytes: one record padded to the ceiling, newline included.
        entries = self.collect("pad=$(printf '%*s' 1048565 ''); printf 'K\\texec\\tcmd%s\\n' \"$pad\" | head -c 1048575; printf '\\n'")
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]["dispatcher"], "exec")

    def test_one_byte_over_the_ceiling_is_rejected(self):
        self.assertIsNone(self.collect("pad=$(printf '%*s' 1048566 ''); printf 'K\\texec\\tcmd%s\\n' \"$pad\""))

    def test_cut_after_a_newline_is_rejected(self):
        # The ceiling falls just after a newline: every record kept is whole,
        # but the list is not.
        self.assertIsNone(self.collect(
            "pad=$(printf '%*s' 1048566 ''); printf 'K\\texec\\tcmd%s\\nL\\texec\\tmore\\n' \"$pad\""))

    def test_helper_without_records_is_never_run(self):
        # Omarchy 4.5: the helper knows only --print, and anything else opens
        # the keybindings picker on screen. It must not be run at all.
        with tempfile.TemporaryDirectory() as tmp:
            opened = Path(tmp) / "picker-opened"
            self.assertIsNone(self.collect(
                "if [[ $1 == --print ]]; then printf 'K\\texec\\tcmd\\n'; else touch %s; printf 'K\\texec\\tcmd\\n'; fi" % opened,
                knows_records=False))
            self.assertFalse(opened.exists())

    def run_with_path(self, entries):
        """The records script with PATH holding only the tools it uses (and
        `entries`: name -> file), so no installed helper is ever reached."""
        with tempfile.TemporaryDirectory() as tmp:
            for tool in ("timeout", "head", "wc", "grep", "printf", "cat"):
                found = shutil.which(tool)
                if found: os.symlink(found, os.path.join(tmp, tool))
            for name, target in entries.items():
                os.symlink(target, os.path.join(tmp, name))
            env = dict(os.environ, PATH=tmp)
            return subprocess.run(["/bin/bash", "-c", self.SCRIPT], capture_output=True, text=True, env=env, timeout=10)

    def test_missing_helper_is_not_an_error(self):
        p = self.run_with_path({})
        self.assertEqual(p.returncode, 1)
        self.assertEqual(p.stdout, "")
        self.assertEqual(p.stderr, "")

    def test_symlinked_helper_is_read(self):
        # Omarchy's layout: the helper on PATH is a symlink to the script.
        with tempfile.TemporaryDirectory() as real:
            script = Path(real) / "omarchy-menu-keybindings"
            script.write_text("#!/bin/bash\nif [[ $1 == --records ]]; then printf 'K\\texec\\tcmd\\n'; fi\n")
            script.chmod(0o700)
            p = self.run_with_path({"omarchy-menu-keybindings": str(script)})
        self.assertEqual(p.returncode, 0)
        self.assertTrue(p.stdout.startswith("K\texec\tcmd\n"))

    def test_cut_record_cannot_be_run(self):
        entries = self.collect("printf 'A   → One\\texec\\tone\\nB   → Two\\texec'")
        self.assertEqual(entries[0]["dispatcher"], "exec")
        self.assertEqual(entries[1], {"label": "B   → Two", "dispatcher": "", "arg": ""})

    def test_killed_helper_is_rejected(self):
        self.assertIsNone(self.collect("printf 'A   → One\\texec\\tone\\n'; kill -TERM $$"))

if __name__ == "__main__":
    unittest.main()
