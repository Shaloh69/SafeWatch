"""R-28: the production worker runs on gk (a guest PC) only at night: WORKER_WINDOW="19:00-06:00" in APP_TZ.
Outside it the worker claims nothing and exits cleanly (its RAM goes back to the host); unset = always on."""
import pytest

from app.worker import nightwindow as N


def m(hhmm: str) -> int:
    h, mi = hhmm.split(":")
    return int(h) * 60 + int(mi)


def test_unset_means_always():
    for spec in (None, "", "always"):
        assert N.parse(spec) is None
        assert N.inside(spec, m("12:00"))


def test_window_crossing_midnight():
    w = "19:00-06:00"
    assert N.inside(w, m("19:00")) and N.inside(w, m("23:59")) and N.inside(w, m("00:00")) and N.inside(w, m("05:59"))
    assert not N.inside(w, m("06:00")) and not N.inside(w, m("12:00")) and not N.inside(w, m("18:59"))


def test_same_day_window():
    w = "13:00-17:30"
    assert N.inside(w, m("13:00")) and N.inside(w, m("17:29"))
    assert not N.inside(w, m("17:30")) and not N.inside(w, m("08:00"))


def test_bad_spec_is_refused_not_ignored():
    # a typo must not silently mean "always on" on a shared PC
    for bad in ("19-06", "25:00-06:00", "19:00", "evening"):
        with pytest.raises(ValueError):
            N.parse(bad)


def test_minutes_until_start():
    assert N.minutes_until_start("19:00-06:00", m("18:00")) == 60
    assert N.minutes_until_start("19:00-06:00", m("06:30")) == 12 * 60 + 30
    assert N.minutes_until_start("19:00-06:00", m("20:00")) == 0      # inside: now
