#include <node_api.h>
#include <errno.h>
#include <limits.h>
#include <string.h>
#include <unistd.h>

static napi_value flush(napi_env env, napi_callback_info info) {
    size_t argc = 1;
    napi_value arg, out;
    double number;
    if (napi_get_cb_info(env, info, &argc, &arg, NULL, NULL) != napi_ok || argc != 1 ||
        napi_get_value_double(env, arg, &number) != napi_ok || !(number >= 0 && number <= INT_MAX) || (int)number != number) {
        napi_throw_type_error(env, NULL, "Expected an open POSIX file descriptor");
        return NULL;
    }
    int rc;
    do { rc = fsync((int)number); } while (rc < 0 && errno == EINTR);
    if (rc < 0) { napi_throw_error(env, "FSYNC_FAILED", strerror(errno)); return NULL; }
    napi_get_undefined(env, &out);
    return out;
}
static napi_value init(napi_env env, napi_value exports) {
    napi_value fn;
    if (napi_create_function(env,"flush",NAPI_AUTO_LENGTH,flush,NULL,&fn) != napi_ok ||
        napi_set_named_property(env,exports,"flush",fn) != napi_ok) return NULL;
    return exports;
}
NAPI_MODULE(ke_fsync, init)
