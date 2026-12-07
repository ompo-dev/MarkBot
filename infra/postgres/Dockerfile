FROM postgres:17-alpine
# gosu is used only to drop privileges by the upstream entrypoint and replica
# bootstrap. Alpine's native su-exec provides the same invocation contract.
RUN apk upgrade --no-cache \
 && apk add --no-cache su-exec \
 && rm /usr/local/bin/gosu
# Record deletion in a separate layer before installing the native equivalent.
RUN cp /sbin/su-exec /usr/local/bin/gosu \
 && cmp /sbin/su-exec /usr/local/bin/gosu
