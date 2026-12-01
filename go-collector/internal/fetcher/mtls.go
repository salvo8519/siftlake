package fetcher

import (
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"os"
)

// MTLSConfig loads client X.509 certificate, private key, and optional custom CA bundle
// for zero-trust mutual TLS connections across HTTPS and PostgreSQL/SQL adapters.
type MTLSConfig struct {
	CertPath string
	KeyPath  string
	CAPath   string
}

func BuildClientTLSConfig(cfg MTLSConfig) (*tls.Config, error) {
	if cfg.CertPath == "" || cfg.KeyPath == "" {
		return &tls.Config{MinVersion: tls.VersionTLS12}, nil
	}

	cert, err := tls.LoadX509KeyPair(cfg.CertPath, cfg.KeyPath)
	if err != nil {
		return nil, fmt.Errorf("load client mTLS keypair: %w", err)
	}

	tlsCfg := &tls.Config{
		MinVersion:   tls.VersionTLS12,
		Certificates: []tls.Certificate{cert},
	}

	if cfg.CAPath != "" {
		caBytes, err := os.ReadFile(cfg.CAPath)
		if err != nil {
			return nil, fmt.Errorf("read custom CA bundle: %w", err)
		}
		pool := x509.NewCertPool()
		if !pool.AppendCertsFromPEM(caBytes) {
			return nil, fmt.Errorf("invalid PEM data in custom CA bundle")
		}
		tlsCfg.RootCAs = pool
	}

	return tlsCfg, nil
}
