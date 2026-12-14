/* Deep Harmony NG Hub bridge. Build with Harmony-NG's MIPS uClibc toolchain. */
/* Exposes getaddrinfo() with strict C99 in the uClibc-ng headers. */
#define _POSIX_C_SOURCE 200112L
#include <arpa/inet.h>
#include <netdb.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/un.h>
#include <unistd.h>

#define BUF_SIZE 8192
static volatile sig_atomic_t running = 1;
static void stop(int signal) { (void)signal; running = 0; }

/* Do not restart recv() after SIGTERM: Hub plugin supervisor expects a prompt exit. */
static void install_signal_handlers(void) {
    struct sigaction action;
    memset(&action, 0, sizeof(action));
    action.sa_handler = stop;
    sigemptyset(&action.sa_mask);
    action.sa_flags = 0;
    sigaction(SIGTERM, &action, NULL);
    sigaction(SIGINT, &action, NULL);
}

/* Extract a JSON string value from Hub-generated plugin datagrams. */
static int json_string(const char *json, const char *key, char *out, size_t cap) {
    char needle[96], *p, *end;
    snprintf(needle, sizeof(needle), "\"%s\"", key);
    p = strstr(json, needle);
    if (!p || !(p = strchr(p + strlen(needle), ':'))) return 0;
    while (*++p == ' ' || *p == '\t') {}
    if (*p != '"') return 0;
    p++; end = out + cap - 1;
    while (*p && *p != '"' && out < end) {
        if (*p == '\\' && p[1]) p++;
        *out++ = *p++;
    }
    *out = '\0';
    return *p == '"';
}

static int json_number(const char *json, const char *key, char *out, size_t cap) {
    char needle[96], *p;
    size_t n = 0;
    snprintf(needle, sizeof(needle), "\"%s\"", key);
    p = strstr(json, needle);
    if (!p || !(p = strchr(p + strlen(needle), ':'))) return 0;
    while (*++p == ' ' || *p == '\t') {}
    while (*p >= '0' && *p <= '9' && n + 1 < cap) out[n++] = *p++;
    out[n] = '\0';
    return n > 0;
}

static void json_escape(const char *in, char *out, size_t cap) {
    const char *end = out + cap - 1;
    while (*in && out < end) {
        if ((*in == '"' || *in == '\\') && out + 2 < end) *out++ = '\\';
        if ((unsigned char)*in >= 0x20) *out++ = *in;
        in++;
    }
    *out = '\0';
}

static int post_event(const char *host, const char *port, const char *token,
                      const char *zone, const char *command, const char *action) {
    struct addrinfo hints, *result = NULL, *it;
    int fd = -1, rc = -1;
    char z[512], c[256], a[64], request[2048], response[128];
    memset(&hints, 0, sizeof(hints)); hints.ai_socktype = SOCK_STREAM;
    if (getaddrinfo(host, port, &hints, &result) != 0) return -1;
    for (it = result; it; it = it->ai_next) {
        fd = socket(it->ai_family, it->ai_socktype, it->ai_protocol);
        if (fd >= 0 && connect(fd, it->ai_addr, it->ai_addrlen) == 0) break;
        if (fd >= 0) close(fd);
        fd = -1;
    }
    freeaddrinfo(result);
    if (fd < 0) return -1;
    json_escape(zone, z, sizeof(z)); json_escape(command, c, sizeof(c)); json_escape(action, a, sizeof(a));
    int body_len = snprintf(request, sizeof(request), "{\"zone_id\":\"%s\",\"command\":\"%s\",\"action\":\"%s\"}", z, c, a);
    int header_len = snprintf(request + body_len, sizeof(request) - (size_t)body_len,
        "POST /v1/command HTTP/1.1\r\nHost: %s\r\nContent-Type: application/json\r\nX-Deep-Harmony-Token: %s\r\nContent-Length: %d\r\nConnection: close\r\n\r\n", host, token, body_len);
    if (body_len <= 0 || header_len <= 0 || body_len + header_len >= (int)sizeof(request)) goto done;
    /* Header was appended after body; send header first, then JSON body. */
    if (send(fd, request + body_len, (size_t)header_len, 0) != header_len ||
        send(fd, request, (size_t)body_len, 0) != body_len) goto done;
    int n = recv(fd, response, sizeof(response) - 1, 0);
    if (n > 0) { response[n] = 0; if (strstr(response, " 202 ")) rc = 0; }
done:
    close(fd); return rc;
}

int main(int argc, char **argv) {
    const char *path = argc > 1 ? argv[1] : getenv("HARMONY_SOCKET");
    struct sockaddr_un address;
    int fd;
    if (!path) return 2;
    install_signal_handlers();
    fd = socket(AF_UNIX, SOCK_DGRAM, 0);
    if (fd < 0) return 2;
    memset(&address, 0, sizeof(address)); address.sun_family = AF_UNIX;
    strncpy(address.sun_path, path, sizeof(address.sun_path) - 1);
    unlink(path);
    if (bind(fd, (struct sockaddr *)&address, sizeof(address)) != 0) { close(fd); return 2; }
    while (running) {
        char input[BUF_SIZE], host[256], port[16], token[256], zone[512], command[256], action[64];
        ssize_t n = recv(fd, input, sizeof(input) - 1, 0);
        if (n < 0) continue;
        input[n] = '\0';
        if (!json_string(input, "command", command, sizeof(command)) ||
            !json_string(input, "bridge_host", host, sizeof(host)) ||
            !json_string(input, "bridge_token", token, sizeof(token)) ||
            !json_string(input, "zone_id", zone, sizeof(zone))) continue;
        if (!json_number(input, "bridge_port", port, sizeof(port))) strcpy(port, "9876");
        if (!json_string(input, "action", action, sizeof(action))) strcpy(action, "tap");
        /* A held remote key is represented by press/repeat/release. Only volume repeats. */
        if (strcmp(action, "release") == 0 ||
            (strcmp(action, "repeat") == 0 && strcmp(command, "VolumeUp") != 0 && strcmp(command, "VolumeDown") != 0)) continue;
        if (post_event(host, port, token, zone, command, action) != 0)
            fprintf(stderr, "bridge delivery failed for %s\n", command);
    }
    unlink(path); close(fd); return 0;
}
