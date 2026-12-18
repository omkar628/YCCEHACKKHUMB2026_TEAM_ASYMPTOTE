"""Isolated NetCDF structure test. No observations are created in the application."""

import netCDF4
import numpy as np
import pytest
from pipeline.emit import extract


def test_product_alignment(tmp_path):
    # DEMO DATA — NOT A REAL SATELLITE OBSERVATION. Only nonphysical array sentinels in pytest temp storage.
    paths = [tmp_path / name for name in ("a.nc", "b.nc", "c.nc")]
    for index, path in enumerate(paths):
        with netCDF4.Dataset(path, "w") as ds:
            for dimension, n in [
                ("row", 2),
                ("col", 2),
                ("wavelength", 285),
                ("flags", 8),
                ("packed", 36),
            ]:
                ds.createDimension(dimension, n)
            if index == 0:
                ds.geotransform = [1.0, 0.5, 0.0, 2.0, 0.0, -0.5]
                loc = ds.createGroup("location")
                loc.createVariable("glt_x", "i4", ("row", "col"))[:] = [[2, 1], [0, 2]]
                loc.createVariable("glt_y", "i4", ("row", "col"))[:] = [[1, 1], [0, 2]]
                params = ds.createGroup("sensor_band_parameters")
                coords = np.cumsum(np.arange(285) * 0.001 + 7) + 375
                params.createVariable("wavelengths", "f8", ("wavelength",))[:] = coords
                good = params.createVariable("good_wavelengths", "i1", ("wavelength",))
                good[:] = 1
                good[4] = 0
                cube = ds.createVariable(
                    "reflectance", "f4", ("row", "col", "wavelength")
                )
                cube[:] = 0
                cube[0, 1, 2] = 0.123
            if index == 1:
                unc = ds.createVariable(
                    "reflectance_uncertainty", "f4", ("row", "col", "wavelength")
                )
                unc[:] = 0.02
                unc[0, 1, 6] = -1
            if index == 2:
                mask = ds.createVariable("mask", "i1", ("row", "col", "flags"))
                mask[:] = 0
                mask[1, 1, 0] = 1
                bits = ds.createVariable("band_mask", "u1", ("row", "col", "packed"))
                bits[:] = 0
                bits[0, 1, 0] = 128
    meta = extract(paths, [1, 1, 2, 2], tmp_path)
    assert meta["nm"] == coords.tolist()
    assert meta["usable"] == 2
    cube = np.load(tmp_path / "emit.npy")
    assert np.isnan(cube[1]).all()
    assert cube[0, 0, 2] == pytest.approx(0.123)
    assert np.isnan(cube[0, 0, [0, 4, 6]]).all()
    assert np.load(tmp_path / "unc.npy")[0, 0, 2] == pytest.approx(0.02)
    with pytest.raises(ValueError, match="overlap"):
        extract(paths, [3, 3, 4, 4], tmp_path)
