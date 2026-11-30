"""verify.py: the close-up second look (crops, which marks, how a verdict changes a mark) and make_checker's switch."""
from __future__ import annotations

import io
import json
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

from app import verify
from app.config import VerifySettings
from app.fake_gemini import FakeGeminiClient
from app.gemini_client import CHECK_SYSTEM, GeminiError
from app.projects import ProjectRepo
from app.schemas import CheckContext
from app.services import make_checker

from .conftest import GUID_DOOR, GUID_WALL


def image_bytes(fmt: str, size: tuple[int, int] = (1000, 500)) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", size, (90, 120, 150)).save(out, format=fmt)
    return out.getvalue()


JPEG = image_bytes("JPEG")
PNG = image_bytes("PNG")

CTX = CheckContext.model_validate({
    "project_id": "testproj", "anchor_id": "A1", "pose_quality": "good", "distance_m": 6.0,
    "visible": [
        {"mark": 1, "guid": GUID_WALL, "ifc_class": "IfcWall", "name": "Partition P-01", "box": [0, 0, 600, 400]},
        {"mark": 2, "guid": GUID_DOOR, "ifc_class": "IfcDoor", "name": "Door D-01", "box": [100, 450, 900, 700]},
        {"mark": 3, "guid": GUID_WALL, "ifc_class": "IfcMember", "name": "Purlin P1", "box": [100, 100, 120, 600]},
        {"mark": 4, "guid": GUID_DOOR, "ifc_class": "IfcBeam", "name": "Beam far", "box": [500, 500, 530, 560]},
    ],
})


def finding(mark: int, status: str, confidence: float = 0.8) -> dict:
    return {"mark": mark, "status": status, "confidence": confidence, "evidence_box": [0, 0, 0, 0],
            "offset": {"direction": "none", "approx_cm": 0}, "explanation": "first pass"}


def test_crop_centres_on_the_box_and_scales_up_small_regions() -> None:
    crop = Image.open(io.BytesIO(verify.crop_jpeg(JPEG, [400, 400, 600, 600])))
    assert max(crop.size) == verify.CROP_LONG_SIDE
    # box 200 x 100 px, padded by 0.6 x 200 = 120 px each side: 440 x 340 px, kept in proportion
    assert abs(crop.width / crop.height - 440 / 340) < 0.02


def test_crop_stays_inside_the_frame_for_a_box_at_the_edge() -> None:
    crop = Image.open(io.BytesIO(verify.crop_jpeg(PNG, [0, 950, 50, 1000])))
    assert crop.format == "JPEG" and min(crop.size) > 0


def test_quiet_candidates_are_thin_or_small_marks_smallest_first() -> None:
    assert verify.quiet_candidates(CTX) == [4, 3]  # a far beam (0.18% of the frame), then a purlin


@pytest.mark.parametrize("first,verdict,mode,status", [
    ("missing", ("present_ok", 0.9), "both", "present_ok"),  # a false alarm removed
    ("missing", ("present_ok", 0.5), "both", "missing"),  # not sure enough to remove it
    ("missing", ("cannot_judge", 0.9), "both", "missing"),  # unchanged unless VERIFY_CONFIRM is on
    ("missing", ("misplaced", 0.9), "both", "cannot_judge"),  # the looks disagree on what is wrong
    ("misplaced", ("misplaced", 0.9), "both", "misplaced"),
    ("different_from_design", ("missing", 0.9), "both", "different_from_design"),
    ("missing", ("present_ok", 0.9), "upgrade", "missing"),
    ("present_ok", ("missing", 0.9), "both", "missing"),  # a thin member the first pass missed
    ("present_ok", ("missing", 0.7), "both", "present_ok"),
    ("cannot_judge", ("missing", 0.8), "both", "missing"),
    ("present_ok", ("misplaced", 0.9), "both", "present_ok"),  # only an empty outline adds a flag
    ("present_ok", ("missing", 0.9), "downgrade", "present_ok"),
])
def test_merge(first: str, verdict: tuple[str, float], mode: str, status: str) -> None:
    changed, note = verify.merge(finding(1, first), {"status": verdict[0], "confidence": verdict[1],
                                                     "offset": {"direction": "left", "approx_cm": 30}, "explanation": "x"}, mode)
    assert (changed or finding(1, first))["status"] == status
    assert note.startswith(first)
    if changed and status in ("present_ok", "cannot_judge"):
        assert changed["offset"] == {"direction": "none", "approx_cm": 0}


class Scripted:
    """First pass from `first`; each verify call answers from `verdicts` by mark (an Exception is raised), after
    `delay_s`; `most_at_once` is the most verify calls that were running at the same time."""

    vertexai = False

    def __init__(self, first: list[dict], verdicts: dict[int, object], *, delay_s: float = 0.0) -> None:
        self.verify_calls: list[dict] = []
        self.at_once = self.most_at_once = 0
        lock = threading.Lock()

        def generate_content(*, model, contents, config):
            if config.system_instruction.startswith(CHECK_SYSTEM):
                payload = {"image_quality": "good", "findings": first, "unexpected": [], "summary": "s"}
            else:
                with lock:
                    self.verify_calls.append({"model": model, "contents": contents, "config": config})
                    self.at_once += 1
                    self.most_at_once = max(self.most_at_once, self.at_once)
                time.sleep(delay_s)
                with lock:
                    self.at_once -= 1
                task = json.loads(contents[-1].text.split("\n", 1)[1])
                answer = verdicts[task["mark"]]
                if isinstance(answer, Exception):
                    raise answer
                payload = answer
            usage = SimpleNamespace(prompt_token_count=1000, candidates_token_count=100, thoughts_token_count=0,
                                    total_token_count=1100)
            return SimpleNamespace(text=json.dumps(payload), parsed=None, usage_metadata=usage, model_version="m",
                                   response_id="r", candidates=[], prompt_feedback=None)

        self.models = SimpleNamespace(generate_content=generate_content)


def verdict(status: str, confidence: float = 0.9) -> dict:
    return {"status": status, "confidence": confidence, "offset": {"direction": "none", "approx_cm": 0}, "explanation": "close look"}


def test_checker_with_verify_changes_only_what_the_second_look_is_sure_of(models: Path) -> None:
    first = [finding(1, "present_ok"), finding(2, "misplaced"), finding(3, "present_ok"), finding(4, "present_ok")]
    client = Scripted(first, {2: verdict("present_ok"), 3: verdict("missing"), 4: ValueError("boom")})
    result = make_checker(ProjectRepo(models), client, verify=True)(JPEG, PNG, CTX, JPEG)
    by_mark = {f["mark"]: f["status"] for f in result["findings"]}
    assert by_mark == {1: "present_ok", 2: "present_ok", 3: "missing", 4: "present_ok"}
    assert len(client.verify_calls) == 3  # marks 2, 4, 3
    parts = client.verify_calls[0]["contents"]
    images = [p for p in parts if getattr(p, "inline_data", None)]
    assert [p.media_resolution for p in images] == [verify.RENDER_RESOLUTION, verify.RESOLUTION, verify.RESOLUTION]
    assert result["usage"]["prompt_tokens"] == 3000  # the first pass and two answered second looks
    assert any(w.startswith("verify: mark 2") for w in result["warnings"])
    assert any("failed" in w for w in result["warnings"])


def test_checker_without_verify_makes_one_call(models: Path) -> None:
    first = [finding(m, "missing") for m in (1, 2, 3, 4)]
    client = Scripted(first, {})
    result = make_checker(ProjectRepo(models), client)(JPEG, PNG, CTX, JPEG)
    assert client.verify_calls == [] and {f["status"] for f in result["findings"]} == {"missing"}


def test_offline_fake_agrees_with_its_first_pass(models: Path) -> None:
    plain = make_checker(ProjectRepo(models), FakeGeminiClient())(JPEG, PNG, CTX, JPEG)
    second = make_checker(ProjectRepo(models), FakeGeminiClient(), verify=True)(JPEG, PNG, CTX, JPEG)
    assert [f["status"] for f in plain["findings"]] == [f["status"] for f in second["findings"]]


def test_decode_reads_only_jpeg_and_png() -> None:
    assert verify.decode(JPEG).mode == verify.decode(PNG).mode == "RGB"
    with pytest.raises(Exception):  # a GIF (or anything else) is never decoded, whatever its size claims
        verify.decode(image_bytes("GIF"))


def test_each_image_is_decoded_once_per_check_however_many_close_ups(models: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # Each close-up used to decode the photo, render and outline image again, in up to 24 threads at once: about
    # 440 MB for one check of 4 MP images. Now the three images are decoded once and every crop is cut from them.
    opened: list[int] = []
    real = Image.open

    def counting_open(*args, **kwargs):
        opened.append(1)
        return real(*args, **kwargs)
    monkeypatch.setattr(verify.Image, "open", counting_open)
    first = [finding(m, "missing") for m in (1, 2, 3, 4)]
    client = Scripted(first, {m: verdict("missing") for m in (1, 2, 3, 4)})
    make_checker(ProjectRepo(models), client, verify=True)(JPEG, PNG, CTX, JPEG)
    assert len(client.verify_calls) == 4
    assert len(opened) == 3


def test_close_ups_at_once_never_exceed_the_workers(models: Path) -> None:
    first = [finding(m, "missing") for m in (1, 2, 3, 4)]
    client = Scripted(first, {m: verdict("missing") for m in (1, 2, 3, 4)}, delay_s=0.05)
    verify.checked(lambda: first_pass(client), JPEG, PNG, JPEG, CTX, client=client, settings=VerifySettings(workers=2))
    assert len(client.verify_calls) == 4 and client.most_at_once == 2


def first_pass(client: "Scripted") -> dict:
    from app import gemini_client
    return gemini_client.check_asbuilt(JPEG, PNG, CTX.model_dump(mode="json"), overlay_jpeg=JPEG, client=client)


def test_settings_choose_the_close_up_model_timeout_and_photo_resolution() -> None:
    first = [finding(1, "present_ok"), finding(2, "misplaced"), finding(3, "present_ok"), finding(4, "present_ok")]
    verdicts = {2: verdict("misplaced"), 3: verdict("present_ok"), 4: verdict("present_ok")}
    client = Scripted(first, verdicts)
    verify.checked(lambda: first_pass(client), JPEG, PNG, JPEG, CTX, client=client,
                   settings=VerifySettings(model="gemini-3.6-flash", photo_resolution="medium", timeout_ms=9000))
    assert {c["model"] for c in client.verify_calls} == {"gemini-3.6-flash"}
    assert {c["config"].http_options.timeout for c in client.verify_calls} == {9000}
    images = [p for p in client.verify_calls[0]["contents"] if getattr(p, "inline_data", None)]
    assert [p.media_resolution for p in images] == [verify.RENDER_RESOLUTION] * 3
    client = Scripted(first, verdicts)
    verify.checked(lambda: first_pass(client), JPEG, PNG, JPEG, CTX, client=client, settings=VerifySettings())
    assert {c["model"] for c in client.verify_calls} == {verify.gemini_client.MODEL_ID}


def test_the_last_note_says_where_the_time_went(models: Path) -> None:
    first = [finding(1, "present_ok"), finding(2, "misplaced"), finding(3, "present_ok"), finding(4, "present_ok")]
    client = Scripted(first, {2: verdict("present_ok"), 3: verdict("missing"), 4: ValueError("boom")})
    result = make_checker(ProjectRepo(models), client, verify=True)(JPEG, PNG, CTX, JPEG)
    note = result["warnings"][-1]
    assert note.startswith("verify: timing ")
    timing = json.loads(note.removeprefix("verify: timing "))
    assert (timing["quiet"], timing["late"], timing["failed"], timing["unfinished"]) == (2, 1, 1, 0)
    assert {"model", "first_pass_s", "tail_s", "slowest_call_s", "crop_cpu_s", "cpu_s", "total_s"} <= set(timing)


def test_once_the_first_pass_answers_the_second_look_waits_only_its_grace(models: Path) -> None:
    # One close-up in seven ran into Gemini's own deadline (about 11 s) and held the whole check for it. Now a close-up
    # not back within the grace leaves its mark as the first pass said, and the check answers.
    first = [finding(1, "present_ok"), finding(2, "misplaced"), finding(3, "present_ok"), finding(4, "present_ok")]
    client = Scripted(first, {2: verdict("present_ok"), 3: verdict("present_ok"), 4: verdict("present_ok")})
    real = client.models.generate_content

    def mark_2_hangs(*, model, contents, config):
        if not config.system_instruction.startswith(CHECK_SYSTEM) and '"mark": 2' in contents[-1].text:
            time.sleep(1.0)
        return real(model=model, contents=contents, config=config)
    client.models.generate_content = mark_2_hangs
    started = time.monotonic()
    out, _usage, notes = verify.checked(lambda: first_pass(client), JPEG, PNG, JPEG, CTX, client=client,
                                        settings=VerifySettings(grace_ms=200))
    assert time.monotonic() - started < 0.8
    assert {f["mark"]: f["status"] for f in out["result"]["findings"]}[2] == "misplaced"  # as the first pass said
    assert "verify: mark 2 ran out of time" in notes
    assert json.loads(notes[-1].removeprefix("verify: timing "))["unfinished"] == 1


def test_verify_settings_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    names = ("VERIFY_MODEL", "VERIFY_TIMEOUT_MS", "VERIFY_GRACE_MS", "VERIFY_MAX_QUIET", "VERIFY_MAX_LATE", "VERIFY_WORKERS",
             "VERIFY_PHOTO_RESOLUTION")
    for name in names:
        monkeypatch.delenv(name, raising=False)
    assert VerifySettings.from_env() == VerifySettings()
    for name, value in zip(names, ("gemini-3.6-flash", "9000", "-1", "8", "6", "0", "medium")):
        monkeypatch.setenv(name, value)
    assert VerifySettings.from_env() == VerifySettings(model="gemini-3.6-flash", timeout_ms=9000, grace_ms=0, max_quiet=8,
                                                       max_late=6, workers=1, photo_resolution="medium")
    monkeypatch.setenv("VERIFY_PHOTO_RESOLUTION", "ultra")
    with pytest.raises(ValueError):
        VerifySettings.from_env()


def test_an_image_that_cannot_be_decoded_skips_the_second_look(models: Path) -> None:
    # A truncated JPEG passes upload validation (its header still gives a size), then fails to decode here.
    truncated = image_bytes("JPEG", (400, 300))
    truncated = truncated[: len(truncated) // 2]
    with pytest.raises(Exception):
        verify.decode(truncated)
    stub = {"result": {"findings": [finding(1, "misplaced")]}, "usage": {"total_tokens": 7}}
    out, usage, notes = verify.checked(lambda: stub, truncated, PNG, JPEG, CTX, client=None)
    assert out is stub
    assert usage == {"prompt_tokens": 0, "output_tokens": 0, "thought_tokens": 0, "total_tokens": 0, "cost_usd_est": 0.0}
    assert notes == ["verify: skipped, an image could not be decoded"]


def test_the_first_look_is_handed_over_while_the_close_ups_settle(models: Path) -> None:
    first = [finding(1, "present_ok"), finding(2, "misplaced"), finding(3, "present_ok"), finding(4, "present_ok")]
    client = Scripted(first, {2: verdict("present_ok"), 3: verdict("missing"), 4: verdict("present_ok")})
    looks: list[tuple[dict, list[int]]] = []
    result = make_checker(ProjectRepo(models), client, verify=True)(JPEG, PNG, CTX, JPEG,
                                                                    on_first_look=lambda r, p: looks.append((r, p)))
    assert len(looks) == 1
    look, pending = looks[0]
    assert pending == [2, 3, 4]  # the thin and small marks, then the flagged one
    assert {f["mark"]: f["status"] for f in look["findings"]}[2] == "misplaced"  # as the first pass said, repaired
    assert {f["mark"]: f["severity"] for f in look["findings"]}[2] is not None
    assert not any(w.startswith("verify:") for w in look["warnings"])
    assert {f["mark"]: f["status"] for f in result["findings"]}[2] == "present_ok"  # the final answer still settles it


def test_a_failing_first_look_handover_does_not_cost_the_check(models: Path) -> None:
    first = [finding(1, "present_ok"), finding(2, "misplaced"), finding(3, "present_ok"), finding(4, "present_ok")]
    client = Scripted(first, {2: verdict("present_ok"), 3: verdict("present_ok"), 4: verdict("present_ok")})

    def boom(_result: dict, _pending: list[int]) -> None:
        raise RuntimeError("the page went away")
    result = make_checker(ProjectRepo(models), client, verify=True)(JPEG, PNG, CTX, JPEG, on_first_look=boom)
    assert {f["mark"]: f["status"] for f in result["findings"]}[2] == "present_ok"


def test_without_the_second_look_there_is_no_early_first_look(models: Path) -> None:
    client = Scripted([finding(m, "missing") for m in (1, 2, 3, 4)], {})
    looks: list[object] = []
    make_checker(ProjectRepo(models), client)(JPEG, PNG, CTX, JPEG, on_first_look=lambda r, p: looks.append(r))
    assert looks == []


def test_quiet_candidates_with_scope_all_take_every_mark_thin_and_small_first() -> None:
    assert verify.quiet_candidates(CTX, scope="all") == [4, 3, 2, 1]
    assert verify.quiet_candidates(CTX, 3, "all") == [4, 3, 2]


def verdict(status: str, confidence: float = 0.9) -> dict:
    return {"status": status, "confidence": confidence, "offset": {"direction": "left", "approx_cm": 60}, "explanation": "close-up"}


def test_a_close_up_may_report_a_passed_column_as_moved_but_not_a_thin_member() -> None:
    def merged(ifc_class: str, **kw: object) -> tuple[dict | None, str]:
        return verify.merge(finding(1, "present_ok"), verdict("misplaced"), "both", ifc_class=ifc_class, **kw)

    changed, note = merged("IfcColumn", confirm=verdict("misplaced"), need_confirm=True)
    assert changed is not None and changed["status"] == "misplaced" and changed["offset"]["approx_cm"] == 60
    assert note == "present_ok -> misplaced"
    for thin in ("IfcMember", "IfcRailing", ""):
        assert merged(thin, confirm=verdict("misplaced"), need_confirm=True)[0] is None
    assert merged("IfcColumn")[0] is None  # with VERIFY_CONFIRM off, as before: only an empty outline adds a flag


def test_a_new_flag_needs_a_confirming_close_up_that_says_the_same() -> None:
    def merged(confirm: dict | None) -> tuple[dict | None, str]:
        return verify.merge(finding(1, "present_ok"), verdict("missing"), "both", ifc_class="IfcBeam", confirm=confirm,
                            need_confirm=True)

    assert merged(verdict("missing"))[0]["status"] == "missing"
    assert merged(verdict("different_from_design"))[0]["status"] == "missing"  # the same problem in other words
    for confirm, why in ((None, "no second close-up"), (verdict("present_ok"), "present_ok 0.90"),
                         (verdict("misplaced"), "misplaced 0.90"), (verdict("missing", 0.5), "missing 0.50")):
        changed, note = merged(confirm)
        assert changed is None and note == f"present_ok kept (missing 0.90, not confirmed: {why})"
    # a flag the first pass raised itself is not held back: two looks already agree
    assert verify.merge(finding(1, "missing"), verdict("missing"), "both", need_confirm=True)[0] is None


def test_the_confirming_look_runs_only_when_a_close_up_reports_a_deviation(monkeypatch: pytest.MonkeyPatch) -> None:
    asked: list[int] = []

    def fake_ask(client: object, request: dict) -> dict:
        asked.append(len(asked))
        status = "missing" if request["mark"] in (2, 4) else "present_ok"
        return {"result": verdict(status), "usage": {"prompt_tokens": 1, "output_tokens": 1, "thought_tokens": 0,
                                                     "total_tokens": 2, "cost_usd_est": 0.001}}

    def fake_request(mark: int, task: dict, *crops: object, **kwargs: object) -> dict:
        return {"mark": mark}

    monkeypatch.setattr(verify, "_ask", fake_ask)
    monkeypatch.setattr(verify, "build_verify_request", fake_request)
    first = {"result": {"findings": [finding(m, "present_ok") for m in (1, 2, 3, 4)]}, "usage": {}}
    out, usage, notes = verify.checked(lambda: first, JPEG, PNG, None, CTX, client=object(),
                                       settings=VerifySettings(scope="all", confirm=True, grace_ms=3000))
    statuses = {f["mark"]: f["status"] for f in out["result"]["findings"]}
    assert statuses == {1: "present_ok", 2: "missing", 3: "present_ok", 4: "missing"}
    assert len(asked) == 6  # four close-ups, and a confirming look each for the door and the far beam
    assert usage["cost_usd_est"] == pytest.approx(0.006)
    assert any(n.endswith("Beam far: present_ok -> missing") for n in notes)


def test_a_flag_becomes_cannot_judge_when_the_close_up_cannot_see_the_element() -> None:
    changed, note = verify.merge(finding(1, "missing"), verdict("cannot_judge", 0.9), "both", need_confirm=True)
    assert changed is not None and changed["status"] == "cannot_judge" and note == "missing -> cannot_judge (unseen 0.90)"
    assert verify.merge(finding(1, "missing"), verdict("cannot_judge", 0.6), "both", need_confirm=True)[0] is None  # not sure enough
    assert verify.merge(finding(1, "missing"), verdict("cannot_judge", 0.9), "upgrade", need_confirm=True)[0] is None
    assert verify.merge(finding(1, "missing"), verdict("cannot_judge", 0.9), "both")[0] is None  # off by default


def test_a_close_up_may_not_report_a_passed_beam_as_moved() -> None:
    assert verify.merge(finding(1, "present_ok"), verdict("misplaced"), "both", ifc_class="IfcBeam", confirm=verdict("misplaced"),
                        need_confirm=True)[0] is None


def test_on_a_thin_member_a_confirming_moved_counts_as_missing() -> None:
    def merged(ifc_class: str) -> dict | None:
        return verify.merge(finding(1, "present_ok"), verdict("missing"), "both", ifc_class=ifc_class,
                            confirm=verdict("misplaced"), need_confirm=True)[0]

    assert merged("IfcMember")["status"] == "missing"  # no bar inside the outline, said two ways
    assert merged("IfcBeam") is None


def test_a_slow_close_up_is_asked_again_and_the_first_answer_wins(monkeypatch: pytest.MonkeyPatch) -> None:
    import threading
    import time as clock

    calls: list[float] = []
    lock = threading.Lock()

    def fake_ask(client: object, request: dict) -> dict:
        with lock:
            calls.append(clock.monotonic())
            first = len(calls) == 1
        if first:
            clock.sleep(1.0)  # the slow one
        return {"result": verdict("present_ok"), "usage": {"prompt_tokens": 1, "output_tokens": 1, "thought_tokens": 0,
                                                           "total_tokens": 2, "cost_usd_est": 0.001}}

    monkeypatch.setattr(verify, "_ask", fake_ask)
    monkeypatch.setattr(verify, "build_verify_request", lambda mark, task, *crops, **kw: {"mark": mark})
    one_mark = CTX.model_copy(update={"visible": CTX.visible[2:3]})  # the purlin
    first = {"result": {"findings": [finding(3, "missing")]}, "usage": {}}
    started = clock.monotonic()
    out, _usage, notes = verify.checked(lambda: first, JPEG, PNG, None, one_mark, client=object(),
                                        settings=VerifySettings(hedge_ms=100, grace_ms=3000))
    assert out["result"]["findings"][0]["status"] == "present_ok"  # the second ask answered; the flag was cleared
    assert len(calls) == 2 and clock.monotonic() - started < 0.9


def test_two_close_ups_that_find_a_column_out_of_its_outline_report_it_moved() -> None:
    moved = {**verdict("misplaced"), "explanation": "stands left of its outline"}
    changed, note = verify.merge(finding(1, "present_ok"), verdict("missing"), "both", ifc_class="IfcColumn", confirm=moved,
                                 need_confirm=True)
    assert changed["status"] == "misplaced" and note == "present_ok -> misplaced"
    assert changed["explanation"] == "stands left of its outline" and changed["offset"]["approx_cm"] == 60
    # a beam stays held back when the two close-ups name different problems
    assert verify.merge(finding(1, "present_ok"), verdict("missing"), "both", ifc_class="IfcBeam", confirm=moved,
                        need_confirm=True)[0] is None


def test_scope_all_is_not_cut_short_by_the_thin_marks_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    asked: list[int] = []
    monkeypatch.setattr(verify, "_ask", lambda client, request: (asked.append(request["mark"]), {
        "result": verdict("present_ok"), "usage": {"prompt_tokens": 1, "output_tokens": 1, "thought_tokens": 0,
                                                   "total_tokens": 2, "cost_usd_est": 0.0}})[1])
    monkeypatch.setattr(verify, "build_verify_request", lambda mark, task, *crops, **kw: {"mark": mark})
    first = {"result": {"findings": [finding(m, "present_ok") for m in (1, 2, 3, 4)]}, "usage": {}}
    verify.checked(lambda: first, JPEG, PNG, None, CTX, client=object(),
                   settings=VerifySettings(scope="all", max_quiet=2, grace_ms=3000))
    assert sorted(asked) == [1, 2, 3, 4]


def test_no_close_up_thread_is_left_waiting_after_the_check_returns(monkeypatch: pytest.MonkeyPatch) -> None:
    """A duplicate call still queued when the check ends is cancelled; the worker waiting on it must give up."""
    import threading
    import time as clock

    def fake_ask(client: object, request: dict) -> dict:
        clock.sleep(0.6)
        raise GeminiError("unavailable", "slow, then refused")

    monkeypatch.setattr(verify, "_ask", fake_ask)
    monkeypatch.setattr(verify, "build_verify_request", lambda mark, task, *crops, **kw: {"mark": mark})
    first = {"result": {"findings": [finding(m, "missing") for m in (1, 2, 3, 4)]}, "usage": {}}
    verify.checked(lambda: first, JPEG, PNG, None, CTX, client=object(),
                   settings=VerifySettings(scope="all", workers=1, hedge_ms=50, grace_ms=200))
    deadline = clock.monotonic() + 6
    while clock.monotonic() < deadline and any(t.name.startswith("verify_") for t in threading.enumerate()):
        clock.sleep(0.1)
    assert not [t.name for t in threading.enumerate() if t.name.startswith("verify_")]


def _with_columns() -> CheckContext:
    visible = CTX.model_dump()["visible"] + [
        {"mark": 5, "guid": GUID_WALL, "ifc_class": "IfcColumn", "name": "RC column B2", "box": [200, 300, 900, 380]},
        {"mark": 6, "guid": GUID_DOOR, "ifc_class": "IfcColumn", "name": "RC column C3", "box": [400, 600, 700, 640]},
    ]
    return CheckContext.model_validate({**CTX.model_dump(), "visible": visible})


def test_quiet_candidates_put_the_largest_columns_first_when_asked() -> None:
    # A column beside its outline is the costliest miss; from a turned view the full-frame look passed B2 at 0.97.
    ctx = _with_columns()
    assert verify.quiet_candidates(ctx) == [4, 3]  # unchanged unless VERIFY_COLUMNS is set
    assert verify.quiet_candidates(ctx, columns=6) == [5, 4, 3]  # mark 6 is too small in the picture (below)
    assert verify.quiet_candidates(ctx, columns=1) == [5, 4, 3]
    assert verify.quiet_candidates(ctx, limit=3, columns=6) == [5, 4, 3]


def test_a_far_column_gets_no_close_up_of_its_own() -> None:
    # Mark 6 covers 1.2% of the frame: too small to judge apart from its neighbours.
    ctx = _with_columns()
    assert [v.mark for v in ctx.visible if v.ifc_class == "IfcColumn" and verify._box_area(v.box) < verify.COLUMN_MIN_BOX] == [6]
    assert 6 not in verify.quiet_candidates(ctx, columns=6)


def test_with_two_looks_a_flag_whose_close_up_failed_is_not_shown_as_a_finding() -> None:
    # 29 Nov: of the flags only one look supported, 12 of 20 were false alarms; where two looks agreed, 1 of 127.
    first = [finding(1, "present_ok"), finding(2, "misplaced"), finding(3, "present_ok"), finding(4, "present_ok")]
    client = Scripted(first, {2: ValueError("boom"), 3: verdict("present_ok"), 4: verdict("present_ok")})
    out, _usage, notes = verify.checked(lambda: first_pass(client), JPEG, PNG, JPEG, CTX, client=client,
                                        settings=VerifySettings(two_looks=True, grace_ms=3000))
    found = {f["mark"]: f for f in out["result"]["findings"]}
    assert found[2]["status"] == "cannot_judge"
    assert "closer look did not finish" in found[2]["explanation"]
    assert any(n.startswith("verify: mark 2 failed") and n.endswith("misplaced -> cannot_judge (no closer look)") for n in notes)
    # Without the setting the first pass's flag stands, as before.
    client = Scripted(first, {2: ValueError("boom"), 3: verdict("present_ok"), 4: verdict("present_ok")})
    out, _usage, _notes = verify.checked(lambda: first_pass(client), JPEG, PNG, JPEG, CTX, client=client,
                                         settings=VerifySettings(grace_ms=3000))
    assert {f["mark"]: f["status"] for f in out["result"]["findings"]}[2] == "misplaced"


def test_the_column_and_two_looks_settings_come_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VERIFY_COLUMNS", "6")
    monkeypatch.setenv("VERIFY_TWO_LOOKS", "1")
    s = VerifySettings.from_env()
    assert (s.columns, s.two_looks) == (6, True)


def test_when_a_close_up_changes_a_verdict_the_summary_follows_the_final_findings() -> None:
    # 30 Nov, live P2: the first look's summary named a beam and the edge protection as missing after the close-ups had
    # cleared them, so the summary contradicted the findings beside it.
    first = [finding(1, "present_ok"), finding(2, "misplaced"), finding(3, "present_ok"), finding(4, "present_ok")]
    client = Scripted(first, {2: verdict("present_ok"), 3: verdict("missing"), 4: verdict("present_ok")})
    out, _usage, _notes = verify.checked(lambda: first_pass(client), JPEG, PNG, JPEG, CTX, client=client,
                                         settings=VerifySettings(grace_ms=3000))
    summary = out["result"]["summary"]
    assert summary != "s"  # the first look's summary is gone
    assert summary.startswith("After a close-up second look:")
    assert "missing" in summary and "out of place" not in summary


def test_when_the_close_ups_change_nothing_gemini_keeps_its_summary() -> None:
    first = [finding(1, "present_ok"), finding(2, "misplaced"), finding(3, "present_ok"), finding(4, "present_ok")]
    client = Scripted(first, {2: verdict("misplaced"), 3: verdict("present_ok"), 4: verdict("present_ok")})
    out, _usage, _notes = verify.checked(lambda: first_pass(client), JPEG, PNG, JPEG, CTX, client=client,
                                         settings=VerifySettings(grace_ms=3000))
    assert out["result"]["summary"] == "s"


def test_the_rebuilt_summary_names_each_flag_and_counts_what_cannot_be_judged() -> None:
    findings = [{"mark": 1, "status": "missing"}, {"mark": 2, "status": "present_ok"}, {"mark": 3, "status": "cannot_judge"},
                {"mark": 4, "status": "misplaced"}]
    text = verify.summary_after_second_look(findings, {1: "RC column C2", 4: "Beam D1-D2"})
    assert text == ("After a close-up second look: RC column C2 is missing; Beam D1-D2 is out of place. "
                    "1 element can't be judged from this photo. The rest match the design.")
    assert verify.summary_after_second_look([{"mark": 2, "status": "present_ok"}], {}) == (
        "After a close-up second look, every element in view matches the design.")


# 30 Nov, Wai on the iPad (cluttered site, turned views): the close-up threw away right first looks. Column B2, built
# 60 cm off and called "moved" by the first look, became "can't judge" because its close-up, cropped on the design
# outline, found the outline empty ("missing"); the edge protection's flag was cleared by one close-up.
def test_a_column_called_moved_stays_flagged_when_its_close_up_finds_the_outline_empty() -> None:
    changed, note = verify.merge(finding(1, "misplaced"), verdict("missing"), "both", ifc_class="IfcColumn")
    assert changed is None and note == "misplaced kept (missing 0.90)"
    changed, _ = verify.merge(finding(1, "missing"), verdict("misplaced"), "both", ifc_class="IfcColumn")
    assert changed is None  # both say the column is not at its outline
    # On other elements the two claims still disagree (a beam "moved" is usually the overlay's alignment error).
    assert verify.merge(finding(1, "misplaced"), verdict("missing"), "both", ifc_class="IfcBeam")[0]["status"] == "cannot_judge"


def test_a_close_up_clears_a_flag_only_when_it_is_quite_sure() -> None:
    # Every correct clear in the 80 logged checks of 29 Nov had a close-up at 0.85 or more.
    assert verify.merge(finding(1, "missing"), verdict("present_ok", 0.8), "both")[0] is None
    assert verify.merge(finding(1, "missing"), verdict("present_ok", 0.85), "both")[0]["status"] == "present_ok"


def test_a_guardrail_or_column_flag_is_cleared_only_when_a_wider_close_up_agrees() -> None:
    def merged(ifc_class: str, confirm: dict | None) -> tuple[dict | None, str]:
        return verify.merge(finding(1, "missing"), verdict("present_ok", 0.95), "both", ifc_class=ifc_class,
                            confirm=confirm, clear_confirm=True)

    for cls in ("IfcRailing", "IfcColumn"):
        assert merged(cls, verdict("present_ok", 0.9))[0]["status"] == "present_ok"
        for confirm, why in ((None, "no second close-up"), (verdict("missing"), "missing 0.90"),
                             (verdict("present_ok", 0.7), "present_ok 0.70")):
            changed, note = merged(cls, confirm)
            assert changed is None and note == f"missing kept (present_ok 0.95, not confirmed: {why})"
    # Other elements: one sure close-up still clears a flag, as measured.
    assert verify.merge(finding(1, "missing"), verdict("present_ok", 0.95), "both", ifc_class="IfcMember")[0]["status"] == "present_ok"


def test_a_close_up_alone_never_raises_a_footing() -> None:
    # A pad footing is a slab at ground level: twice on 30 Nov and twice in the logged sweeps a close-up called one
    # missing that was there. A footing is flagged only when the first look flags it.
    for before in ("present_ok", "cannot_judge"):
        assert verify.merge(finding(1, before), verdict("missing", 0.95), "both", ifc_class="IfcFooting",
                            confirm=verdict("missing", 0.95), need_confirm=True)[0] is None


def test_a_column_flag_that_a_quiet_close_up_would_clear_gets_a_wider_look_first(monkeypatch: pytest.MonkeyPatch) -> None:
    # The column's close-up starts before the first pass answers; once the first pass flags it, the wider look runs.
    asked: list[tuple[int, bool]] = []
    lock = threading.Lock()

    def fake_ask(client: object, request: dict) -> dict:
        with lock:  # each mark's first call is its close-up, a second call the wider look
            wide = any(m == request["mark"] for m, _ in asked)
            asked.append((request["mark"], wide))
        status = "missing" if wide else "present_ok"
        return {"result": verdict(status, 0.95), "usage": {"prompt_tokens": 1, "output_tokens": 1, "thought_tokens": 0,
                                                            "total_tokens": 2, "cost_usd_est": 0.001}}

    def fake_request(mark: int, task: dict, *crops: object, **kwargs: object) -> dict:
        return {"mark": mark}

    ctx = _with_columns()
    monkeypatch.setattr(verify, "_ask", fake_ask)
    monkeypatch.setattr(verify, "build_verify_request", fake_request)

    def first() -> dict:
        time.sleep(0.2)  # the column's close-up is back before the first pass
        return {"result": {"findings": [finding(m, "misplaced" if m == 5 else "present_ok") for m in (1, 2, 3, 4, 5, 6)]},
                "usage": {}}

    out, _usage, notes = verify.checked(first, JPEG, PNG, None, ctx, client=object(),
                                        settings=VerifySettings(columns=4, critical_guard=True, grace_ms=3000))
    statuses = {f["mark"]: f["status"] for f in out["result"]["findings"]}
    assert statuses[5] == "misplaced"  # the wider look disagrees with the close-up: the first look's flag stands
    assert (5, True) in asked
    assert any(n == "verify: mark 5 RC column B2: misplaced kept (present_ok 0.95, not confirmed: missing 0.95)" for n in notes)


def test_the_critical_guard_setting_comes_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    assert VerifySettings().critical_guard is False
    monkeypatch.setenv("VERIFY_CRITICAL_GUARD", "1")
    assert VerifySettings.from_env().critical_guard is True


def test_with_the_guard_a_column_or_guardrail_flag_whose_close_up_failed_stands_at_low_confidence() -> None:
    # 30 Nov, Gemini slow: B2's close-up timed out twice and two looks turned the right flag into "can't judge".
    ctx = _with_columns()
    first = [finding(1, "present_ok"), finding(2, "missing", 0.9), finding(3, "present_ok"), finding(4, "present_ok"),
             finding(5, "misplaced", 0.95), finding(6, "present_ok")]
    client = Scripted(first, {2: ValueError("boom"), 5: ValueError("boom"), 3: verdict("present_ok"), 4: verdict("present_ok"),
                              6: verdict("present_ok")})
    out, _usage, notes = verify.checked(lambda: gemini_first_pass(client, ctx), JPEG, PNG, JPEG, ctx, client=client,
                                        settings=VerifySettings(two_looks=True, critical_guard=True, columns=4, grace_ms=3000))
    found = {f["mark"]: f for f in out["result"]["findings"]}
    assert found[5]["status"] == "misplaced" and found[5]["confidence"] == 0.55  # the column's flag stands, low
    assert found[5]["explanation"].endswith("The closer look did not finish: check it on site.")
    assert found[2]["status"] == "cannot_judge"  # mark 2 is a door: as before, one look is not enough
    assert any(n.endswith("misplaced kept at low confidence (no closer look)") for n in notes)


def gemini_first_pass(client: "Scripted", ctx: CheckContext) -> dict:
    from app import gemini_client
    return gemini_client.check_asbuilt(JPEG, PNG, ctx.model_dump(mode="json"), overlay_jpeg=JPEG, client=client)
