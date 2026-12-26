# Build for the v4-time64 Hub platform (uClibc-ng 1.0.59).
# This package manifest targets v4-time64; use the matching 2026.08-1 toolchain.
TOOLCHAIN_VER ?= 2026.08-1
HARMONY_NG_DIR ?= ../../harmony-ng
ifeq ($(TOOLCHAIN_VER),2017.05)
TOOLCHAIN_DIR ?= $(HARMONY_NG_DIR)/build/toolchains/mips32--uclibc--stable
TARGET_FLAGS =
else
TOOLCHAIN_DIR ?= $(HARMONY_NG_DIR)/build/toolchains/mips32--uclibc--stable-$(TOOLCHAIN_VER)
TARGET_FLAGS = -no-pie -Wl,-z,max-page-size=4096
endif
CROSS_CC ?= $(TOOLCHAIN_DIR)/bin/mips-buildroot-linux-uclibc-gcc
CROSS_STRIP ?= $(TOOLCHAIN_DIR)/bin/mips-buildroot-linux-uclibc-strip
CFLAGS ?= -Wall -Wextra -Werror -Os -std=c99 $(TARGET_FLAGS)
OUT = bin/deep_harmony_ng

.PHONY: all check-toolchain host package clean

all: check-toolchain $(OUT)

check-toolchain:
	@test -x "$(CROSS_CC)" || { \
		echo "Missing Harmony-NG MIPS toolchain: $(CROSS_CC)" >&2; \
		echo "Install the Bootlin MIPS toolchain selected by TOOLCHAIN_VER=$(TOOLCHAIN_VER)" >&2; \
		exit 1; \
	}

$(OUT): deep_harmony_ng.c
	mkdir -p bin
	$(CROSS_CC) $(CFLAGS) -o $@ $<
	$(CROSS_STRIP) $@

# Syntax/warning test only. Output cannot run on a Harmony-NG Hub.
host:
	mkdir -p bin
	$(CC) -Wall -Wextra -Werror -Os -std=c99 -o bin/deep_harmony_ng.host deep_harmony_ng.c

package: all manifest.json
	tar -czf deep-harmony-ng.tar.gz manifest.json bin/deep_harmony_ng

clean:
	rm -rf bin deep-harmony-ng.tar.gz
