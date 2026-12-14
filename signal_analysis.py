import numpy as np
import webrtcvad

RATE = 16000


def analyze(raw):
    pcm = np.frombuffer(raw, "<i2").astype(float) / 32768
    vad = webrtcvad.Vad(2)
    result = []
    for i in range(0, len(pcm) - 319, 320):
        frame = pcm[i : i + 320]
        db = round(float(10 * np.log10(max(np.mean(frame**2), 1e-10))), 1)
        voice = vad.is_speech(raw[i * 2 : i * 2 + 640], RATE)
        samples = pcm[max(0, i - 320) : i + 640]
        pitch = None
        if db > -60 and len(samples) >= 640:
            x = samples - samples.mean()
            corr = np.fft.irfft(abs(np.fft.rfft(x, 2048)) ** 2)[:302]
            energy = np.r_[0, np.cumsum(x * x)]
            lag = np.arange(302)
            norm = 2 * corr / (energy[len(x) - lag] + energy[-1] - energy[lag] + 1e-10)
            peaks = (
                np.where(
                    (norm[1:-1] > norm[:-2])
                    & (norm[1:-1] >= norm[2:])
                    & (norm[1:-1] > 0.62)
                )[0]
                + 1
            )
            peaks = peaks[peaks >= 32]
            if len(peaks):
                k = next(k for k in peaks if norm[k] >= norm[peaks].max() * 0.94)
                a, b, c = norm[k - 1 : k + 2]
                pitch = round(float(RATE / (k + 0.5 * (a - c) / (a - 2 * b + c))), 1)
        result.append(
            [
                db,
                pitch,
                voice,
                bool(np.max(abs(frame)) > 0.999),
                *[
                    round(float(v), 4)
                    for v in np.max(abs(frame.reshape(4, -1)), axis=1)
                ],
            ]
        )
    return result


def spans(rows, test, minimum=250):
    start = None
    for i in range(len(rows) + 1):
        if i < len(rows) and test(rows[i]):
            if start is None:
                start = i * 20
        elif start is not None:
            if i * 20 - start >= minimum:
                yield start, i * 20
            start = None
