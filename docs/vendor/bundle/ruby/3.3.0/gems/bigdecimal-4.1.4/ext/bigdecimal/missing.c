#include <ruby/ruby.h>

#ifdef HAVE_RUBY_ATOMIC_H
# include <ruby/atomic.h>
#endif

#ifdef RUBY_ATOMIC_PTR_CAS
# define ATOMIC_PTR_CAS(var, old, new) RUBY_ATOMIC_PTR_CAS(var, old, new)
#endif

#if defined(__GNUC__) && (__GNUC__ > 4 || (__GNUC__ == 4 && __GNUC_MINOR__ >= 6))
/* GCC warns about unknown sanitizer, which is annoying. */
# undef NO_SANITIZE
# define NO_SANITIZE(x, y) \
    _Pragma("GCC diagnostic push") \
    _Pragma("GCC diagnostic ignored \"-Wattributes\"") \
    __attribute__((__no_sanitize__(x))) y; \
    _Pragma("GCC diagnostic pop") \
    y
#endif

#undef strtod
#define strtod BigDecimal_strtod
#undef dtoa
#define dtoa BigDecimal_dtoa
#undef hdtoa
#define hdtoa BigDecimal_hdtoa

/*
 * GCC 4.6.3 has no __has_include and still evaluates dtoa.c's
 * `#elif __has_include(<stdckdint.h>)` after the preceding `#if` group is
 * taken, failing with "missing binary operator before token". GCC 4.9.4 skips
 * it. dtoa.c is a verbatim copy of ruby/ruby's missing/dtoa.c, so the fix
 * lives here rather than in that file.
 * Remove this once required_ruby_version is 4.0 or later: Ruby 4.0 compiles
 * the same line itself, so any compiler that built it accepts dtoa.c as is.
 */
#ifndef __has_include
# define __has_include(header) 0
#endif
#include "missing/dtoa.c"
