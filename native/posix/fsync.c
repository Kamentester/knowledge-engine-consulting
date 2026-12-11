#include <node_api.h>
#include <errno.h>
#include <limits.h>
#include <string.h>
#include <stdio.h>
#include <fcntl.h>
#ifdef __linux__
#include <sys/syscall.h>
#include <linux/fs.h>
#endif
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

static napi_value rename_new(napi_env env, napi_callback_info info) {
    size_t argc = 2, from_len, to_len;
    napi_value argv[2];
    char from[PATH_MAX], to[PATH_MAX];
    if (napi_get_cb_info(env, info, &argc, argv, NULL, NULL) != napi_ok || argc != 2 ||
        napi_get_value_string_utf8(env, argv[0], NULL, 0, &from_len) != napi_ok || from_len >= sizeof(from) ||
        napi_get_value_string_utf8(env, argv[1], NULL, 0, &to_len) != napi_ok || to_len >= sizeof(to) ||
        napi_get_value_string_utf8(env, argv[0], from, sizeof(from), NULL) != napi_ok || strlen(from) != from_len ||
        napi_get_value_string_utf8(env, argv[1], to, sizeof(to), NULL) != napi_ok || strlen(to) != to_len) {
        napi_throw_type_error(env, NULL, "Expected two POSIX paths");
        return NULL;
    }
    int rc;
#if defined(__APPLE__)
    rc = renamex_np(from, to, RENAME_EXCL);
#elif defined(__linux__) && defined(SYS_renameat2)
    rc = syscall(SYS_renameat2, AT_FDCWD, from, AT_FDCWD, to, RENAME_NOREPLACE);
#else
    errno = ENOSYS;
    rc = -1;
#endif
    if (rc < 0) { napi_throw_error(env, "RENAME_NEW_FAILED", strerror(errno)); return NULL; }
    napi_value out;
    napi_get_undefined(env, &out);
    return out;
}
static napi_value init(napi_env env, napi_value exports) {
    napi_value fn;
    if (napi_create_function(env,"flush",NAPI_AUTO_LENGTH,flush,NULL,&fn) != napi_ok ||
        napi_set_named_property(env,exports,"flush",fn) != napi_ok) return NULL;
    if (napi_create_function(env,"renameNew",NAPI_AUTO_LENGTH,rename_new,NULL,&fn) != napi_ok ||
        napi_set_named_property(env,exports,"renameNew",fn) != napi_ok) return NULL;
    return exports;
}
NAPI_MODULE(ke_fsync, init)
