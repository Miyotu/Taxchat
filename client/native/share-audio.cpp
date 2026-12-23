// Sound of a screen share (Windows 10 2004 and later).
//
//   share-audio.exe exclude <pid>    everything on this computer except that process tree
//   share-audio.exe window <hwnd>    only the application that owns the window
//
// Writes 48 kHz stereo 16-bit PCM to stdout until stdin closes and "ready" to stderr
// once it records. Leaving our own process out keeps the voices of a call from being sent
// back to the people who are speaking.
//
// Build (MinGW-w64):
//   g++ -O2 -s -static -municode -o share-audio.exe share-audio.cpp -lole32 -lmmdevapi -luuid
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <fcntl.h>
#include <io.h>
#include <stdio.h>
#include <wchar.h>

// From audioclientactivationparams.h, which MinGW does not ship.
enum AUDIOCLIENT_ACTIVATION_TYPE {
    AUDIOCLIENT_ACTIVATION_TYPE_DEFAULT = 0,
    AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK = 1
};
enum PROCESS_LOOPBACK_MODE {
    PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE = 0,
    PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE = 1
};
struct AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
    DWORD TargetProcessId;
    PROCESS_LOOPBACK_MODE ProcessLoopbackMode;
};
struct AUDIOCLIENT_ACTIVATION_PARAMS {
    AUDIOCLIENT_ACTIVATION_TYPE ActivationType;
    AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS ProcessLoopbackParams;
};

static HANDLE done;

class Completion : public IActivateAudioInterfaceCompletionHandler, public IAgileObject {
public:
    STDMETHODIMP QueryInterface(REFIID id, void **out) override {
        if (id == __uuidof(IUnknown) || id == __uuidof(IActivateAudioInterfaceCompletionHandler)) {
            *out = static_cast<IActivateAudioInterfaceCompletionHandler *>(this);
        } else if (id == __uuidof(IAgileObject)) {
            *out = static_cast<IAgileObject *>(this);
        } else {
            *out = nullptr;
            return E_NOINTERFACE;
        }
        return S_OK;
    }
    // Lives as long as the program.
    STDMETHODIMP_(ULONG) AddRef() override { return 2; }
    STDMETHODIMP_(ULONG) Release() override { return 1; }
    STDMETHODIMP ActivateCompleted(IActivateAudioInterfaceAsyncOperation *) override {
        SetEvent(done);
        return S_OK;
    }
};

static int fail(const char *step, HRESULT code) {
    fprintf(stderr, "%s failed: 0x%08lx\n", step, (unsigned long)code);
    return 1;
}

static DWORD WINAPI exitWithParent(void *) {
    char byte;
    DWORD read;
    while (ReadFile(GetStdHandle(STD_INPUT_HANDLE), &byte, 1, &read, nullptr) && read) {}
    ExitProcess(0);
}

int wmain(int argc, wchar_t **argv) {
    if (argc != 3) return fail("arguments", E_INVALIDARG);
    const bool window = !wcscmp(argv[1], L"window");
    DWORD pid = 0;
    if (window) GetWindowThreadProcessId((HWND)(uintptr_t)_wcstoui64(argv[2], nullptr, 10), &pid);
    else pid = wcstoul(argv[2], nullptr, 10);
    if (!pid) return fail("process", E_INVALIDARG);

    _setmode(_fileno(stdout), _O_BINARY);
    CreateThread(nullptr, 0, exitWithParent, nullptr, 0, nullptr);
    HRESULT hr = CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    if (FAILED(hr)) return fail("COM", hr);

    AUDIOCLIENT_ACTIVATION_PARAMS params = {};
    params.ActivationType = AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK;
    params.ProcessLoopbackParams.TargetProcessId = pid;
    params.ProcessLoopbackParams.ProcessLoopbackMode = window
        ? PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE
        : PROCESS_LOOPBACK_MODE_EXCLUDE_TARGET_PROCESS_TREE;
    PROPVARIANT value = {};
    value.vt = VT_BLOB;
    value.blob.cbSize = sizeof(params);
    value.blob.pBlobData = reinterpret_cast<BYTE *>(&params);

    done = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    Completion completion;
    IActivateAudioInterfaceAsyncOperation *operation = nullptr;
    hr = ActivateAudioInterfaceAsync(L"VAD\\Process_Loopback", __uuidof(IAudioClient), &value, &completion, &operation);
    if (FAILED(hr)) return fail("activation", hr);
    if (WaitForSingleObject(done, 5000) != WAIT_OBJECT_0) return fail("activation", E_ABORT);
    HRESULT result = E_FAIL;
    IUnknown *unknown = nullptr;
    hr = operation->GetActivateResult(&result, &unknown);
    if (FAILED(hr) || FAILED(result)) return fail("activation", FAILED(hr) ? hr : result);
    IAudioClient *client = nullptr;
    hr = unknown->QueryInterface(__uuidof(IAudioClient), reinterpret_cast<void **>(&client));
    if (FAILED(hr)) return fail("audio client", hr);

    WAVEFORMATEX format = {};
    format.wFormatTag = WAVE_FORMAT_PCM;
    format.nChannels = 2;
    format.nSamplesPerSec = 48000;
    format.wBitsPerSample = 16;
    format.nBlockAlign = 4;
    format.nAvgBytesPerSec = 48000 * 4;
    hr = client->Initialize(AUDCLNT_SHAREMODE_SHARED,
        AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
        2000000, 0, &format, nullptr);
    if (FAILED(hr)) return fail("format", hr);
    HANDLE ready = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    client->SetEventHandle(ready);
    IAudioCaptureClient *capture = nullptr;
    hr = client->GetService(__uuidof(IAudioCaptureClient), reinterpret_cast<void **>(&capture));
    if (FAILED(hr)) return fail("capture", hr);
    hr = client->Start();
    if (FAILED(hr)) return fail("start", hr);
    fputs("ready\n", stderr);
    fflush(stderr);

    static const BYTE silence[4096] = {};
    for (;;) {
        WaitForSingleObject(ready, 200);
        UINT32 packet = 0;
        while (SUCCEEDED(hr = capture->GetNextPacketSize(&packet)) && packet) {
            BYTE *data;
            UINT32 frames;
            DWORD flags;
            hr = capture->GetBuffer(&data, &frames, &flags, nullptr, nullptr);
            if (FAILED(hr)) return fail("read", hr);
            size_t bytes = size_t(frames) * 4;
            if (flags & AUDCLNT_BUFFERFLAGS_SILENT) {
                for (size_t left = bytes; left;) {
                    size_t part = left < sizeof(silence) ? left : sizeof(silence);
                    fwrite(silence, 1, part, stdout);
                    left -= part;
                }
            } else {
                fwrite(data, 1, bytes, stdout);
            }
            capture->ReleaseBuffer(frames);
        }
        if (FAILED(hr)) return fail("read", hr);
        if (fflush(stdout)) return 0;
    }
}
