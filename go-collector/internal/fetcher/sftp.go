package fetcher

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"path"
	"path/filepath"
	"time"

	"github.com/pkg/sftp"
	"github.com/universal-data-collector/go-collector/internal/config"
	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"
)

func fetchSFTP(ctx context.Context, src config.SourceConfig, stagingDir, runID string) (*FetchResult, error) {
	cfg := src.SFTP
	if cfg == nil {
		return nil, errors.New("missing sftp configuration")
	}

	timeout := time.Duration(cfg.TimeoutSeconds) * time.Second
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	maxRetries := cfg.MaxRetries
	if maxRetries <= 0 {
		maxRetries = 3
	}

	sshCfg, err := buildSSHClientConfig(cfg, timeout)
	if err != nil {
		return nil, err
	}

	port := cfg.Port
	if port <= 0 {
		port = 22
	}
	addr := net.JoinHostPort(cfg.Host, fmt.Sprintf("%d", port))

	var lastErr error
	for attempt := 0; attempt < maxRetries; attempt++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		res, err := attemptSFTPDownload(ctx, addr, sshCfg, cfg.RemotePath, stagingDir, runID, timeout)
		if err == nil {
			return res, nil
		}
		lastErr = err

		if attempt+1 < maxRetries {
			if sleepErr := sleepWithBackoff(ctx, attempt, cfg.BaseBackoffMs); sleepErr != nil {
				return nil, sleepErr
			}
		}
	}

	return nil, fmt.Errorf("sftp fetch failed after %d attempts: %w", maxRetries, lastErr)
}

func buildSSHClientConfig(cfg *config.SFTPConfig, timeout time.Duration) (*ssh.ClientConfig, error) {
	var authMethods []ssh.AuthMethod

	if cfg.PrivateKeyPath != "" {
		keyBytes, err := os.ReadFile(cfg.PrivateKeyPath)
		if err != nil {
			return nil, fmt.Errorf("read sftp private key %q: %w", cfg.PrivateKeyPath, err)
		}
		signer, err := ssh.ParsePrivateKey(keyBytes)
		if err != nil {
			return nil, fmt.Errorf("parse sftp private key: %w", err)
		}
		authMethods = append(authMethods, ssh.PublicKeys(signer))
	}

	if cfg.Password != "" {
		authMethods = append(authMethods, ssh.Password(cfg.Password))
	}

	if len(authMethods) == 0 {
		return nil, errors.New("sftp requires either private_key_path or password")
	}

	var hostKeyCallback ssh.HostKeyCallback
	if cfg.KnownHostsPath != "" {
		cb, err := knownhosts.New(cfg.KnownHostsPath)
		if err != nil {
			return nil, fmt.Errorf("load known_hosts %q: %w", cfg.KnownHostsPath, err)
		}
		hostKeyCallback = cb
	} else {
		// Local container testing without pre-seeded known_hosts; configure known_hosts_path in production.
		hostKeyCallback = ssh.InsecureIgnoreHostKey()
	}

	return &ssh.ClientConfig{
		User:            cfg.Username,
		Auth:            authMethods,
		HostKeyCallback: hostKeyCallback,
		Timeout:         timeout,
	}, nil
}

func attemptSFTPDownload(
	ctx context.Context,
	addr string,
	sshCfg *ssh.ClientConfig,
	remotePath, stagingDir, runID string,
	timeout time.Duration,
) (*FetchResult, error) {
	dialer := &net.Dialer{Timeout: timeout}
	rawConn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("dial sftp %s: %w", addr, err)
	}
	_ = rawConn.SetDeadline(time.Now().Add(timeout))

	sshConn, chans, reqs, err := ssh.NewClientConn(rawConn, addr, sshCfg)
	if err != nil {
		_ = rawConn.Close()
		return nil, fmt.Errorf("ssh handshake %s: %w", addr, err)
	}
	client := ssh.NewClient(sshConn, chans, reqs)
	defer func() { _ = client.Close() }()

	sftpClient, err := sftp.NewClient(client)
	if err != nil {
		return nil, fmt.Errorf("open sftp subsystem: %w", err)
	}
	defer func() { _ = sftpClient.Close() }()

	remoteFile, err := sftpClient.Open(remotePath)
	if err != nil {
		return nil, fmt.Errorf("open remote file %q: %w", remotePath, err)
	}
	defer func() { _ = remoteFile.Close() }()

	origName := path.Base(remotePath)
	ext := filepath.Ext(origName)
	localPath, digest, written, err := writeStreamAndHash(remoteFile, stagingDir, runID, ext)
	if err != nil {
		return nil, err
	}

	return &FetchResult{
		LocalFilePath:    localPath,
		OriginalFilename: origName,
		PayloadSHA256:    digest,
		BytesWritten:     written,
	}, nil
}
